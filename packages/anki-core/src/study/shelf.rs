//! Private shelves use the original local file until pairing. After
//! pairing the database owns membership, but activity stays on-device.
use super::*;
use chrono::{Days, Local, TimeZone};
use history::{now, Event, History};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
};

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Hash)]
#[serde(deny_unknown_fields)]
pub(super) struct Card {
    note_guid: String,
    card_ord: u32,
}
#[derive(Serialize, Deserialize)]
struct Row {
    name: String,
    refs: Vec<Card>,
}
#[derive(Default, Serialize, Deserialize)]
struct Shelf {
    sets: Vec<Row>,
    recent: Vec<Value>,
}

#[derive(Deserialize)]
pub(super) struct Edit {
    op: String,
    name: String,
    id: Option<String>,
    before: Option<Vec<Card>>,
    refs: Option<Vec<Card>>,
}
#[derive(Deserialize)]
pub(super) struct Change {
    card: Value,
    suspend: bool,
}
pub(crate) struct Storage {
    file: PathBuf,
    paired: bool,
    pending: bool,
    migrated: bool,
    pub(super) history: History,
}
#[derive(Deserialize)]
struct Config {
    folder: PathBuf,
    paired: bool,
}

pub(crate) fn configure(db: &Backend, input: &str) -> Result<String, String> {
    let Config { folder, paired } = serde_json::from_str(input).map_err(error)?;
    let mut store = Storage {
        file: folder.join("study-sets.json"),
        paired,
        pending: paired,
        migrated: false,
        history: History {
            folder: folder.join("Time Machine"),
            ..Default::default()
        },
    };
    // Don't block offline grading on a damaged shelf. The first reader
    // or writer retries and reports the error until the user repairs it.
    let _ = store.prepare(db);
    *db.storage.lock().map_err(error)? = Some(store);
    Ok("{}".into())
}

impl Storage {
    fn read(&self) -> Result<Shelf, String> {
        match fs::read(&self.file) {
            Ok(data) => serde_json::from_slice(&data).map_err(error),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Shelf::default()),
            Err(e) => Err(error(e)),
        }
    }
    fn save(&self, shelf: &Shelf) -> Result<(), String> {
        let mut temp =
            tempfile::NamedTempFile::new_in(self.file.parent().unwrap()).map_err(error)?;
        serde_json::to_writer(&mut temp, shelf).map_err(error)?;
        temp.persist(&self.file).map_err(error)?;
        Ok(())
    }
    fn prepare(&mut self, db: &Backend) -> Result<(), String> {
        if !self.pending {
            return Ok(());
        }
        if self.file.try_exists().map_err(error)?
            && db.command(
                "OrbitSync",
                json!({"action":"studySetImportStatus","source":"ios"}),
            )?["imported"]
                != true
        {
            let shelf = self.read()?;
            let sets = shelf
                .sets
                .into_iter()
                .map(|r| Ok(json!({"id":identifier()?,"name":r.name,"refs":r.refs})))
                .collect::<Result<Vec<Value>, String>>()?;
            db.command(
                "OrbitSync",
                json!({"action":"importStudySets","source":"ios","sets":sets}),
            )?;
            self.migrated = shelf.recent.is_empty();
        }
        self.pending = false;
        Ok(())
    }
    fn migrate(&mut self, shelf: &mut Shelf) -> Result<(), String> {
        // Foundation represents non-string dictionary keys as alternating
        // keys and values. Validate the entire batch before clearing it.
        if !shelf.recent.is_empty() {
            let mut batch = Vec::new();
            for pair in shelf.recent.chunks(2) {
                let card = serde_json::from_value(pair[0].clone()).map_err(error)?;
                let time = pair
                    .get(1)
                    .and_then(Value::as_f64)
                    .ok_or_else(|| error("Invalid study history."))?;
                if time >= now() - 30. * 86400. {
                    batch.push(Event::state(card, false, "Browser", time));
                }
            }
            batch.sort_by(|a, b| a.time.total_cmp(&b.time));
            self.history.append(batch, None)?;
            shelf.recent.clear();
            self.save(shelf)?;
        }
        self.migrated = true;
        Ok(())
    }
    fn list(&mut self, db: &Backend, refs: bool) -> Result<Value, String> {
        self.prepare(db)?;
        let mut sets = if self.paired {
            if !self.migrated {
                // An unreadable fallback must never hide an imported set.
                if let Ok(mut old) = self.read() {
                    self.migrate(&mut old)?;
                }
            }
            db.command("OrbitSync", json!({"action":"studySets","refs":refs}))?["sets"].take()
        } else {
            let mut shelf = self.read()?;
            self.migrate(&mut shelf)?;
            json!(shelf.sets)
        };
        let timing = db.command("SchedTimingToday", json!({}))?;
        let cutoff = text(&timing["nextDayAt"])?.parse::<i64>().map_err(error)?;
        let start = Local
            .timestamp_opt(cutoff, 0)
            .single()
            .and_then(|t| t.checked_sub_days(Days::new(1)))
            .map(|t| t.timestamp())
            .unwrap_or(cutoff - 86400);
        let recent = self
            .history
            .events(start as f64 - history::EPOCH)?
            .into_iter()
            .filter(|e| e.source == "Browser" && e.field == "State" && e.after == "Active")
            .map(|e| e.card)
            .collect::<Vec<_>>();
        let active = cards(db, json!({"refs":recent}))?
            .into_iter()
            .filter(|c| c["suspended"] == false)
            .map(|mut c| c["ref"].take())
            .collect::<Vec<_>>();
        sets.as_array_mut()
            .ok_or_else(|| error("Missing sets."))?
            .insert(0, json!({"name":"Unsuspended today","refs":active}));
        Ok(sets)
    }
    fn get(&mut self, db: &Backend, id: &str) -> Result<Value, String> {
        self.prepare(db)?;
        if self.paired {
            let item = db.command(
                "OrbitSync",
                json!({"action":"studySets","id":id,"refs":true}),
            )?["sets"]
                .get_mut(0)
                .map(Value::take)
                .ok_or_else(|| error("This study set is no longer available."))?;
            if item["id"] == id && item["deletedAt"].is_null() {
                return Ok(item);
            }
        }
        Err(error("This study set is no longer available."))
    }
    fn edit(&mut self, db: &Backend, edit: Edit) -> Result<Value, String> {
        let Edit {
            op,
            name,
            id,
            before,
            refs,
        } = edit;
        let stale = || error("The study set changed. Reopen Study sets.");
        self.prepare(db)?;
        let (old, next): (HashSet<Card>, HashSet<Card>) = if self.paired {
            let refs = refs.unwrap_or_default();
            let (change, old) = if op == "create" {
                (
                    json!({"op":"create","set":{"name":name,"id":identifier()?,"refs":refs}}),
                    HashSet::new(),
                )
            } else {
                if !matches!(op.as_str(), "add" | "remove" | "delete") {
                    return Err(stale());
                }
                let id = id.ok_or_else(stale)?;
                let mut item = self.get(db, &id)?;
                if item["name"] != name {
                    return Err(stale());
                }
                (
                    json!({"op":op,"id":id,"refs":refs}),
                    serde_json::from_value(item["refs"].take()).map_err(error)?,
                )
            };
            db.command("OrbitSync", json!({"action":"editStudySet","edit":change}))?;
            let refs = refs.into_iter().collect();
            let next = match op.as_str() {
                "delete" => HashSet::new(),
                "remove" => old.difference(&refs).cloned().collect(),
                _ => old.union(&refs).cloned().collect(),
            };
            (old, next)
        } else {
            let mut shelf = self.read()?;
            self.migrate(&mut shelf)?;
            let index = shelf.sets.iter().position(|s| s.name == name);
            if op != "replace" || index.map(|i| &shelf.sets[i].refs) != before.as_ref() {
                return Err(stale());
            }
            if let Some(i) = index {
                shelf.sets.remove(i);
            }
            if let Some(refs) = &refs {
                shelf.sets.insert(
                    index.unwrap_or(shelf.sets.len()),
                    Row {
                        name: name.clone(),
                        refs: refs.clone(),
                    },
                )
            }
            self.save(&shelf)?;
            (
                before.unwrap_or_default().into_iter().collect(),
                refs.unwrap_or_default().into_iter().collect(),
            )
        };
        let label = |present| {
            if present {
                "Included".to_owned()
            } else {
                "Absent".to_owned()
            }
        };
        let _ = self.history.append(
            old.symmetric_difference(&next)
                .map(|card| Event {
                    card: card.clone(),
                    field: format!("Set · {name}"),
                    before: label(old.contains(card)),
                    after: label(next.contains(card)),
                    source: "Study set".into(),
                    time: now(),
                })
                .collect(),
            None,
        );
        Ok(Value::Null)
    }
}

fn cards(db: &Backend, mut input: Value) -> Result<Vec<Value>, String> {
    input["action"] = json!("studyCards");
    serde_json::from_value(db.command("OrbitSync", input)?["cards"].take()).map_err(error)
}

pub(super) fn change(db: &Backend, changes: Vec<Change>, incoming: bool) -> Result<Value, String> {
    let refs = changes.iter().map(|c| &c.card["ref"]).collect::<Vec<_>>();
    let mut current = HashMap::new();
    for card in cards(db, json!({"refs":refs}))? {
        let key = card["ref"].to_string();
        current
            .entry(key)
            .and_modify(|c| *c = Value::Null)
            .or_insert(card);
    }
    let mut ids = HashSet::new();
    let (mut suspend, mut restore, mut events) = (vec![], vec![], vec![]);
    if changes.is_empty() {
        return Err(error("Choose distinct cards."));
    }
    for Change {
        mut card,
        suspend: target,
    } in changes
    {
        let id = text(&card["id"])?.parse::<i64>().map_err(error)?;
        if !ids.insert(id) {
            return Err(error("Choose distinct cards."));
        }
        // Compare the original deck path, including hierarchy separators.
        if current.get(&card["ref"].to_string()) != Some(&card) || card["suspended"] == target {
            return Err(error("The selection changed. Review the cards again."));
        }
        if target {
            suspend.push(id)
        } else {
            restore.push(id)
        }
        events.push(Event::state(
            serde_json::from_value(card["ref"].take()).map_err(error)?,
            target,
            if incoming { "Study set" } else { "Browser" },
            now(),
        ));
    }
    let result = db.command(
        "OrbitStudyPatch",
        json!({"suspend":suspend,"restore":restore}),
    )?;
    if let Some(store) = db
        .storage
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
    {
        let _ = store
            .history
            .append(events, result["step"].as_u64().map(|s| s as usize));
    }
    Ok(result["step"].clone())
}

pub(super) fn execute(db: &Backend, request: Request) -> Result<Value, String> {
    use Request::*;
    let mut guard = db.storage.lock().map_err(error)?;
    let store = guard
        .as_mut()
        .ok_or_else(|| error("Open a private study profile first."))?;
    match request {
        History => store.history.export(),
        ClearHistory => store.history.clear(),
        StudySets { refs } => store.list(db, refs),
        StudySet { id } => store.get(db, &id),
        LocalMembership { name } => {
            if store.paired {
                return Ok(Value::Null);
            }
            let mut shelf = store.read()?;
            store.migrate(&mut shelf)?;
            Ok(shelf
                .sets
                .into_iter()
                .find(|r| r.name == name)
                .map(|r| json!({"before":r.refs}))
                .unwrap_or(json!({})))
        }
        EditMembership { edit } => store.edit(db, edit),
        RestoreSet { id, deleted_at } => {
            store.prepare(db)?;
            if !store.paired {
                return Err(error("Reopen Study sets."));
            }
            db.command("OrbitSync",json!({"action":"editStudySet","edit":{"op":"restore","id":id,"deletedAt":deleted_at}}))
        }
        _ => Err(error("Unsupported shelf request.")),
    }
}
