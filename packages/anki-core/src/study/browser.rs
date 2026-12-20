use super::*;
use ring::rand::{SecureRandom, SystemRandom};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

// A search belongs to the open handle, never the network connection. Retain
// matching IDs only. An unfiltered page uses the last primary key instead.
#[derive(Clone, Default)]
pub(crate) struct Searches(Arc<Mutex<HashMap<String, Vec<String>>>>);
impl Searches {
    pub(crate) fn clear(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
    pub(super) fn open(&self, ids: Vec<String>) -> Result<Value, String> {
        let mut bytes = [0; 16];
        SystemRandom::new().fill(&mut bytes).map_err(error)?;
        let token = hex::encode(bytes);
        let total = ids.len();
        self.0.lock().map_err(error)?.insert(token.clone(), ids);
        Ok(json!({"token":token,"total":total}))
    }
    pub(super) fn end(&self, token: &str) -> Result<Value, String> {
        self.0.lock().map_err(error)?.remove(token);
        Ok(Value::Null)
    }
}

impl Backend {
    pub(super) fn filters(&self, field: &str) -> Result<Value, String> {
        let sql = match field {
            "deck" => "SELECT name FROM decks",
            "tag" => "SELECT tag FROM tags",
            "note" => "SELECT name FROM notetypes",
            "card" => "SELECT name FROM templates",
            _ => return Err(error("Unknown filter field.")),
        };
        Ok(self
            .select(sql, json!([]))?
            .into_iter()
            .map(|row| row[0].clone())
            .collect())
    }
    pub(super) fn search(
        &self,
        text: String,
        scope: String,
        deck: Option<String>,
    ) -> Result<Vec<String>, String> {
        let mut nodes: Vec<_> = [text, scope]
            .into_iter()
            .filter(|s| !s.is_empty())
            .map(|s| json!({"parsableText":s}))
            .collect();
        if let Some(id) = deck {
            let deck = self.command("GetDeck", json!({"did":id}))?;
            nodes.push(json!({"deck":deck["name"]}));
        }
        let search = if nodes.is_empty() {
            json!("")
        } else {
            self.command(
                "BuildSearchString",
                json!({"group":{"nodes":nodes,"joiner":"AND"}}),
            )?["val"]
                .take()
        };
        let mut matches = self.command(
            "SearchCards",
            json!({"search":search,"order":{"custom":"c.id desc"}}),
        )?;
        serde_json::from_value(matches["ids"].take()).map_err(error)
    }
    pub(super) fn page(
        &self,
        token: Option<String>,
        offset: usize,
        before: Option<String>,
        limit: usize,
    ) -> Result<Value, String> {
        if !(1..=100).contains(&limit) {
            return Err(error("Invalid card range."));
        }
        let mut total = Value::Null;
        let ids: Vec<_> = if let Some(token) = token {
            self.searches
                .0
                .lock()
                .map_err(error)?
                .get(&token)
                .ok_or_else(|| error("This search has ended."))?
                .iter()
                .skip(offset)
                .take(limit)
                .cloned()
                .collect()
        } else {
            let found = if let Some(before) = before {
                self.select(
                    "SELECT id FROM cards WHERE id < ? ORDER BY id DESC LIMIT ?",
                    json!([before, limit]),
                )?
            } else {
                total = self.select("SELECT count(*) FROM cards", json!([]))?[0][0].take();
                self.select(
                    "SELECT id FROM cards ORDER BY id DESC LIMIT ?",
                    json!([limit]),
                )?
            };
            found.iter().map(|r| r[0].to_string()).collect()
        };
        let mut rows = Vec::new();
        if !ids.is_empty() {
            for row in self.select("SELECT c.id,d.name,CASE WHEN instr(n.flds,char(31)) > 0
                 THEN substr(n.flds,1,instr(n.flds,char(31))-1) ELSE n.flds END,n.tags,c.queue FROM cards c
                 JOIN notes n ON n.id=c.nid JOIN decks d ON d.id=c.did
                 WHERE c.id IN (SELECT value FROM json_each(?)) ORDER BY c.id DESC",json!([json!(ids).to_string()]))? {
                let title=self.command("StripHtml",json!({"text":row[2],"mode":"PRESERVE_MEDIA_FILENAMES"}))?;
                rows.push(json!({"id":row[0].to_string(),"deck":row[1],"title":title["val"],"tags":row[3],"queue":row[4]}));
            }
        }
        Ok(json!({"rows":rows,"total":total,"consumed":ids.len()}))
    }

    pub(super) fn face(&self, id: &str) -> Result<Value, String> {
        let card = self.command("RenderExistingCard", json!({"cardId":id}))?;
        let content = |key: &str| -> Result<String, String> {
            card[key]
                .as_array()
                .ok_or_else(|| error("Missing card content."))?
                .iter()
                .map(|node| text(&node["text"]))
                .collect()
        };
        let (front, back) =
            static_faces::prepare(content("questionNodes")?, content("answerNodes")?);
        Ok(json!({"front":front,"back":back,"css":card["css"]}))
    }

    pub(super) fn detail(&self, id: &str) -> Result<Value, String> {
        let card = self.command("GetCard", json!({"cid":id}))?;
        let note = self.command("GetNote", json!({"nid":card["noteId"]}))?;
        let draft = self.draft(&note, text(&card["deckId"])?)?;
        let deck = self.command("GetDeck", json!({"did":draft.deck_id}))?;
        let names=self.select("SELECT n.name,t.name FROM notetypes n JOIN templates t ON n.id=t.ntid
            JOIN cards c ON c.id=? WHERE n.id=? AND (t.ord=c.ord OR t.ord=0) ORDER BY t.ord DESC LIMIT 1",json!([id,note["notetypeId"]]))?.pop().unwrap_or_default();
        let history: Vec<_> = self
            .select(
                "SELECT id,ease,time FROM revlog WHERE cid=? ORDER BY id DESC LIMIT 30",
                json!([id]),
            )?
            .iter()
            .map(|r| json!({"timestamp":r[0],"rating":r[1],"milliseconds":r[2]}))
            .collect();
        Ok(
            json!({"face":self.face(id)?,"draft":draft,"noteType":names[0],"template":names[1],"reviews":card["reps"],
                  "queue":card["queue"],"interval":card["interval"],"lapses":card["lapses"],"deck":deck["name"],"history":history}),
        )
    }
}
