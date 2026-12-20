use super::*;
use ring::digest::{digest, SHA256};
use unicase::UniCase;

#[derive(Deserialize, Serialize)]
pub(super) struct Draft {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<String>,
    #[serde(rename = "deckID")]
    pub(super) deck_id: String,
    labels: Vec<String>,
    fields: Vec<String>,
    tags: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<Revision>,
}

#[derive(Deserialize, Serialize)]
struct Revision {
    identity: String,
    contents: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Target {
    Note,
    Deck,
}

// Match existing sorted Foundation JSON receipts, including escaped slashes.
// Never retain a draft or note text in the local receipt table.
fn fingerprint(input: Value) -> String {
    let bytes = input.to_string().replace('/', r"\/");
    hex::encode(digest(&SHA256, bytes.as_bytes()))
}

impl Draft {
    pub(super) fn ticket(&self, id: String) -> Value {
        json!({"kind":"note","id":id,"fingerprint":fingerprint(json!(self))})
    }
}
pub(super) fn deck_ticket(ticket: String, name: &str, id: &str, expected: &str) -> Value {
    json!({"kind":"deck","id":ticket,"fingerprint":fingerprint(json!([id,expected,name]))})
}

impl Backend {
    pub(super) fn draft(&self, note: &Value, deck: &str) -> Result<Draft, String> {
        let labels = self.command("GetFieldNames", json!({"ntid":note["notetypeId"]}))?;
        let labels: Vec<String> = serde_json::from_value(labels["vals"].clone()).map_err(error)?;
        let fields: Vec<String> = serde_json::from_value(note["fields"].clone()).map_err(error)?;
        let tags: Vec<String> = serde_json::from_value(note["tags"].clone()).map_err(error)?;
        let tags = tags.join(" ");
        let mut identity = vec![
            note["id"].clone(),
            note["guid"].clone(),
            note["notetypeId"].clone(),
        ];
        identity.extend(labels.iter().map(|s| json!(s)));
        let mut contents = fields.clone();
        contents.push(tags.clone());
        Ok(Draft {
            id: Some(text(&note["id"])?.into()),
            deck_id: deck.into(),
            labels,
            fields,
            tags,
            revision: Some(Revision {
                identity: fingerprint(json!(identity)),
                contents: fingerprint(json!(contents)),
            }),
        })
    }
    pub(super) fn edit_saved(&self, edit: &Value) -> Result<Value, String> {
        Ok(self.command("OrbitSync", json!({"action":"editReceipt","edit":edit}))?["saved"].take())
    }

    // The owner runs this without yielding. A stale draft is a read-only
    // result. TypeScript merges it and retries against the returned revision.
    pub(super) fn submit_note(
        &self,
        draft: Draft,
        ticket: Option<String>,
    ) -> Result<Value, String> {
        let ticket = ticket.map(|id| draft.ticket(id));
        if let Some(edit) = &ticket {
            if self.edit_saved(edit)? == true {
                return Ok(Value::Null);
            }
        }
        let mut note = if let Some(id) = &draft.id {
            let mut note = self.command("GetNote", json!({"nid":id}))?;
            let current = self.draft(&note, &draft.deck_id)?;
            let mismatch = || {
                error("The note or its fields changed. Copy your edits before reopening the note.")
            };
            let base = draft.revision.as_ref().ok_or_else(mismatch)?;
            let latest = current.revision.as_ref().ok_or_else(mismatch)?;
            if base.identity != latest.identity
                || draft.labels != current.labels
                || draft.fields.len() != current.fields.len()
            {
                return Err(mismatch());
            }
            if base.contents != latest.contents {
                return Ok(json!(current));
            }
            if draft.fields == current.fields && draft.tags == current.tags {
                return Ok(Value::Null);
            }
            note["fields"] = json!(draft.fields);
            note
        } else {
            if draft.revision.is_some() {
                return Err(error("The original note is missing."));
            }
            if !self
                .command("GetDeck", json!({"did":draft.deck_id}))
                .is_ok_and(|d| !d["normal"].is_null())
            {
                return Err(error(
                    "This deck is no longer available. Choose another deck to save the note.",
                ));
            }
            let ty = self.command("GetNotetypeIdByName", json!({"val":"Basic"}))?;
            let mut note = self.command("NewNote", json!({"ntid":ty["ntid"]}))?;
            let fields: Vec<_> = draft
                .fields
                .iter()
                .map(|s| {
                    s.replace('&', "&amp;")
                        .replace('<', "&lt;")
                        .replace('>', "&gt;")
                        .replace('\n', "<br>")
                })
                .collect();
            note["fields"] = json!(fields);
            note
        };
        if draft.fields.iter().any(|s| s.contains(['\0', '\u{1f}'])) {
            return Err(error("Remove unsupported control characters."));
        }
        note["tags"] = json!(draft.tags.split_whitespace().collect::<Vec<_>>());
        let state = self.command("NoteFieldsCheck", note.clone())?;
        if !matches!(state["state"].as_str(), Some("NORMAL" | "DUPLICATE")) {
            return Err(error("Check the first field and any cloze deletions."));
        }
        if draft.id.is_none() {
            self.command("AddNote", json!({"note":note,"deckId":draft.deck_id}))?;
        } else if let Some(edit) = ticket {
            self.command("OrbitEdit", json!({"edit":edit,"input":{"notes":[note]}}))?;
        } else {
            self.command("UpdateNotes", json!({"notes":[note]}))?;
        }
        Ok(Value::Null)
    }

    pub(super) fn submit_deck(
        &self,
        name: String,
        id: Option<String>,
        expected: Option<String>,
        ticket: Option<String>,
    ) -> Result<Value, String> {
        let edit = if let Some(id) = &id {
            let expected = expected
                .as_ref()
                .ok_or_else(|| error("Reopen the deck to load its current name."))?;
            ticket.map(|ticket| deck_ticket(ticket, &name, id, expected))
        } else {
            None
        };
        if let Some(edit) = &edit {
            if self.edit_saved(edit)? == true {
                return Ok(json!(id));
            }
        }
        let name = name.trim();
        if name.chars().count() > 256 || name.split("::").any(|s| s.trim().is_empty()) {
            return Err(error("Enter a valid deck name."));
        }
        let names = self.command("GetDeckNames", json!({"includeFiltered":true}))?;
        let names = names["entries"]
            .as_array()
            .ok_or_else(|| error("Could not read deck names."))?;
        if let Some(id) = &id {
            let current = names
                .iter()
                .find(|d| d["id"] == *id)
                .and_then(|d| d["name"].as_str())
                .ok_or_else(|| {
                    error("This deck was removed. Copy your name before closing the editor.")
                })?;
            if current == name {
                return Ok(json!(id));
            }
            if Some(current) != expected.as_deref() {
                return Ok(json!({"saved":current}));
            }
        }
        if names.iter().any(|d| {
            d["id"].as_str() != id.as_deref()
                && d["name"]
                    .as_str()
                    .is_some_and(|s| UniCase::new(s) == UniCase::new(name))
        }) {
            return Err(error("A deck with this name already exists."));
        }
        if let Some(id) = id {
            let input = json!({"deckId":id,"newName":name});
            if let Some(edit) = edit {
                self.command("OrbitEdit", json!({"edit":edit,"input":input}))?;
            } else {
                self.command("RenameDeck", input)?;
            }
            Ok(json!(id))
        } else {
            let mut deck = self.command("NewDeck", json!({}))?;
            deck["name"] = json!(name);
            Ok(self.command("AddDeck", deck)?["id"].take())
        }
    }

    pub(super) fn delete_item(
        &self,
        target: Target,
        id: String,
        revision: Option<String>,
    ) -> Result<Value, String> {
        let preview = self.command(
            "OrbitSync",
            json!({"action":"deletionPreview","target":target,"id":id}),
        )?;
        let Some(revision) = revision else {
            return Ok(preview);
        };
        if preview["revision"] != revision {
            return Err(error("The collection changed. Review the deletion again."));
        }
        match target {
            Target::Deck => self.command("RemoveDecks", json!({"dids":[id]}))?,
            Target::Note => self.command("RemoveNotes", json!({"noteIds":[id]}))?,
        };
        Ok(Value::Null)
    }
}
