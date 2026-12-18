//! Device-only history. The original Foundation format uses seconds
//! since 2001 and mixes plain arrays with base64 raw DEFLATE batches.
//! Keep it readable in both directions across upgrades and rollbacks.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::PathBuf,
};

pub(super) const EPOCH: f64 = 978307200.;
const MONTH: f64 = 30. * 86400.;
pub(super) fn now() -> f64 {
    Utc::now().timestamp_millis() as f64 / 1000. - EPOCH
}
#[derive(Serialize, Deserialize)]
pub(super) struct Event {
    #[serde(rename = "ref")]
    pub card: shelf::Card,
    pub field: String,
    pub before: String,
    pub after: String,
    pub source: String,
    pub time: f64,
}
impl Event {
    pub fn state(card: shelf::Card, suspend: bool, source: &str, time: f64) -> Self {
        let (before, after) = if suspend {
            ("Active", "Suspended")
        } else {
            ("Suspended", "Active")
        };
        Self {
            card,
            field: "State".into(),
            before: before.into(),
            after: after.into(),
            source: source.into(),
            time,
        }
    }
}

#[derive(Default)]
pub(super) struct History {
    pub folder: PathBuf,
    pub inverses: BTreeMap<usize, Vec<Event>>,
}

impl History {
    fn journals(&self) -> Result<Vec<(i64, PathBuf)>, String> {
        fs::create_dir_all(&self.folder).map_err(error)?;
        let mut files = Vec::new();
        for item in fs::read_dir(&self.folder).map_err(error)? {
            let item = item.map_err(error)?;
            let path = item.path();
            if !item.file_type().map_err(error)?.is_file()
                || path.extension().is_none_or(|s| s != "jsonl")
            {
                continue;
            }
            if let Some(day) = path
                .file_stem()
                .and_then(|s| s.to_str())
                .and_then(|s| s.parse::<i64>().ok())
            {
                if day < Utc::now().timestamp() / 86400 - 30 {
                    fs::remove_file(path).map_err(error)?;
                } else {
                    files.push((day, path));
                }
            }
        }
        files.sort();
        Ok(files)
    }
    pub fn events(&self, since: f64) -> Result<Vec<Event>, String> {
        let start = since.max(now() - MONTH);
        let mut result = vec![];
        for (day, file) in self.journals()? {
            if day < ((start + EPOCH) / 86400.) as i64 {
                continue;
            }
            let data = fs::read(file).map_err(error)?;
            for line in data.split(|b| *b == b'\n').filter(|l| !l.is_empty()) {
                let events: Vec<Event> = if line.first() == Some(&b'"') {
                    let encoded: String = serde_json::from_slice(line).map_err(error)?;
                    let bytes = STANDARD.decode(encoded).map_err(error)?;
                    let mut decoded = Vec::new();
                    DeflateDecoder::new(bytes.as_slice())
                        .read_to_end(&mut decoded)
                        .map_err(error)?;
                    serde_json::from_slice(&decoded).map_err(error)?
                } else {
                    serde_json::from_slice(line).map_err(error)?
                };
                result.extend(events.into_iter().filter(|e| e.time >= start));
            }
        }
        Ok(result)
    }
    pub fn export(&self) -> Result<Value, String> {
        let mut events = json!(self.events(f64::NEG_INFINITY)?);
        for e in events.as_array_mut().unwrap() {
            e["time"] = json!((e["time"].as_f64().unwrap() + EPOCH) * 1000.);
        }
        Ok(events)
    }
    pub fn clear(&mut self) -> Result<Value, String> {
        for (_, file) in self.journals()? {
            fs::remove_file(file).map_err(error)?;
        }
        self.inverses.clear();
        Ok(Value::Null)
    }
    pub fn append(&mut self, events: Vec<Event>, step: Option<usize>) -> Result<(), String> {
        if events.is_empty() {
            return Ok(());
        }
        let path = self
            .folder
            .join(format!("{}.jsonl", Utc::now().timestamp() / 86400));
        if !path.try_exists().map_err(error)? {
            self.journals()?;
        }
        let mut line = serde_json::to_vec(&events).map_err(error)?;
        if line.len() >= 256 {
            let mut deflater = DeflateEncoder::new(Vec::new(), Compression::fast());
            deflater.write_all(&line).map_err(error)?;
            let packed = serde_json::to_vec(&STANDARD.encode(deflater.finish().map_err(error)?))
                .map_err(error)?;
            if packed.len() < line.len() {
                line = packed
            }
        }
        line.push(b'\n');
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .and_then(|mut f| f.write_all(&line))
            .map_err(error)?;
        if let Some(step) = step {
            self.inverses.insert(step, events);
            if self.inverses.len() > 100 {
                self.inverses.pop_first();
            }
        }
        Ok(())
    }
    pub fn undo(&mut self, step: usize) {
        if let Some(mut batch) = self.inverses.remove(&step) {
            for e in &mut batch {
                std::mem::swap(&mut e.before, &mut e.after);
                e.source = "Undo".into();
                e.time = now();
            }
            let _ = self.append(batch, None);
        }
    }
    pub fn grade(&mut self, db: &Backend, receipt: &Value, grade: &str) -> Result<(), String> {
        let Some(step) = receipt["steps"][0].as_u64() else {
            return Ok(());
        };
        let card = db.command(
            "OrbitSync",
            json!({"action":"studyCards","ids":[receipt["card"]]}),
        )?;
        let previous = receipt["previous"]
            .as_u64()
            .ok_or_else(|| error("Missing review count."))?;
        self.append(
            vec![Event {
                card: serde_json::from_value(card["cards"][0]["ref"].clone()).map_err(error)?,
                field: "Reviews".into(),
                before: previous.to_string(),
                after: (previous + 1).to_string(),
                source: grade[..1].to_uppercase() + &grade[1..],
                time: now(),
            }],
            Some(step as usize),
        )
    }
}
