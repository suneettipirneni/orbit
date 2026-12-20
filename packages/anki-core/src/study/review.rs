//! A presentation owns its timer and its dependency watch. Retire both
//! before a queued tap can act on an edited question with the same card ID.
use super::*;
use crate::sync::ReviewWatch;
use ring::rand::{SecureRandom, SystemRandom};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

struct Turn {
    token: String,
    card: String,
    start: Instant,
    face: Value,
    watch: Option<ReviewWatch>,
}

#[derive(Default)]
pub(crate) struct Reviewer {
    turn: Option<Turn>,
    session: receipts::Session,
    generation: u64,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub(super) enum Command {
    Next {
        deck: String,
    },
    Refresh {
        deck: String,
        token: Option<String>,
        session: Option<String>,
    },
    Bury {
        token: String,
    },
    Grade {
        token: String,
        grade: String,
        session: Option<String>,
    },
    Result {
        token: String,
        grade: String,
        session: String,
    },
    Progress {
        session: String,
    },
    Current,
    Undo {
        step: usize,
    },
}

pub(super) fn identifier() -> Result<String, String> {
    let mut nonce = [0; 16];
    SystemRandom::new().fill(&mut nonce).map_err(error)?;
    nonce[6] = (nonce[6] & 0x0f) | 0x40;
    nonce[8] = (nonce[8] & 0x3f) | 0x80;
    let id = hex::encode(nonce);
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &id[..8],
        &id[8..12],
        &id[12..16],
        &id[16..20],
        &id[20..]
    ))
}
fn ticket(token: &str) -> String {
    token.replace('-', "").to_ascii_lowercase()
}
fn rating(name: &str) -> Result<usize, String> {
    ["again", "hard", "good", "easy"]
        .iter()
        .position(|s| *s == name)
        .map(|i| i + 1)
        .ok_or_else(|| error("Invalid rating."))
}

pub(super) fn execute(db: &Backend, command: Command, paired: bool) -> Result<Value, String> {
    use Command::*;
    // Undo also runs for non-review operations. The shared Undo hook
    // retires the presentation and drops only the matching receipt.
    if let Undo { step } = command {
        if db.orbit_review_steps().map_err(error)?.first() != Some(&step) {
            return Err(error("This rating can no longer be undone."));
        }
        return db.command("Undo", json!({}));
    }
    let mut state = db.reviewer.lock().map_err(error)?;
    match command {
        Next { deck } => state.present(db, &deck, None, paired),
        Refresh {
            deck,
            token,
            session,
        } => {
            let mut page = state.present(db, &deck, token, paired)?;
            page["steps"] = json!(db.orbit_review_steps().map_err(error)?);
            if let Some(session) = session {
                page["progress"] = state.session.progress(db, &session).unwrap_or_default();
            }
            Ok(page)
        }
        Grade {
            token,
            grade,
            session,
        } => state.grade(db, &token, &grade, session, paired),
        Bury { token } => {
            let (turn, _) = state.current(db, &token)?;
            db.command(
                "BuryOrSuspendCards",
                json!({"cardIds":[turn.card],"mode":"BURY_USER"}),
            )?;
            state.retire();
            Ok(Value::Null)
        }
        Result {
            token,
            grade,
            session,
        } => state
            .session
            .lookup(db, &session, &ticket(&token), rating(&grade)?, paired),
        Progress { session } => state.session.progress(db, &session),
        Current => Ok(json!(state.turn.as_ref().map(|t| &t.token))),
        Undo { .. } => unreachable!(),
    }
}

impl Reviewer {
    pub(crate) fn watch(&self) -> Option<&ReviewWatch> {
        self.turn.as_ref()?.watch.as_ref()
    }
    pub(crate) fn retire(&mut self) {
        self.turn = None;
    }
    pub(crate) fn undo(&mut self, step: Option<u64>) {
        self.retire();
        self.session.undo(step);
    }

    fn present(
        &mut self,
        db: &Backend,
        deck: &str,
        token: Option<String>,
        paired: bool,
    ) -> Result<Value, String> {
        let mut page = json!({});
        // A late refresh from a previous screen cannot consume a newer turn.
        if let (Some(token), Some(turn)) = (&token, &self.turn) {
            if ticket(token) != ticket(&turn.token) {
                return Ok(json!({"queuedCardID":turn.card}));
            }
        }
        let previous = self.turn.take();
        if db.command("GetCurrentDeck", json!({}))?["id"] != deck {
            if db
                .select("SELECT 1 FROM decks WHERE id=?", json!([deck]))?
                .is_empty()
            {
                return Ok(page);
            }
            db.command("SetCurrentDeck", json!({"did":deck}))?;
        }
        let queue = db.command("GetQueuedCards", json!({"fetchLimit":if paired{3}else{1}}))?;
        if paired {
            let mut priority = Vec::new();
            for item in queue["cards"].as_array().into_iter().flatten() {
                if let Ok(rows) = db.select(
                    "SELECT flds FROM notes WHERE id=?",
                    json!([item["card"]["noteId"]]),
                ) {
                    if let Some(row) = rows.first() {
                        priority.push(row[0].clone())
                    }
                }
            }
            page["priority"] = json!(priority);
        }
        let top = &queue["cards"][0];
        if top.is_null() {
            return Ok(page);
        }
        let card = text(&top["card"]["id"])?;
        page["queuedCardID"] = json!(card);
        if token.is_some() && previous.as_ref().is_none_or(|t| t.card != card) {
            return Ok(page);
        }
        let intervals = db.command("DescribeNextStates", top["states"].clone())?;
        if intervals["vals"].as_array().map(Vec::len) != Some(4) {
            return Err(error("Missing review intervals."));
        }
        let counts = [
            &queue["newCount"],
            &queue["learningCount"],
            &queue["reviewCount"],
        ];
        let remaining: u64 = counts.iter().filter_map(|v| v.as_u64()).sum();
        let turn = if let Some(previous) = previous.filter(|_| token.is_some()) {
            previous
        } else {
            let watch = if paired {
                let mut result =
                    db.command("OrbitSync", json!({"action":"watchReview","cardId":card}))?;
                Some(serde_json::from_value(result["watch"].take()).map_err(error)?)
            } else {
                None
            };
            self.generation += 1;
            Turn {
                token: identifier()?,
                card: card.into(),
                face: db.face(card)?,
                start: Instant::now(),
                watch,
            }
        };
        page["turn"] = json!({"id":turn.token,"cardID":card,"deckName":top["context"]["deckName"],
            "counts":counts,"remaining":remaining,"intervals":intervals["vals"],"face":turn.face,
            "generation":self.generation,"watched":turn.watch.is_some()});
        self.turn = Some(turn);
        Ok(page)
    }

    fn current(&self, db: &Backend, token: &str) -> Result<(&Turn, Value), String> {
        let stale = || error("This card has changed. Reopen the deck.");
        let turn = self
            .turn
            .as_ref()
            .filter(|t| ticket(&t.token) == ticket(token))
            .ok_or_else(stale)?;
        let top = db.command("GetQueuedCards", json!({"fetchLimit":1}))?["cards"]
            .get_mut(0)
            .map(Value::take)
            .ok_or_else(stale)?;
        if top["card"]["id"] != turn.card {
            return Err(stale());
        }
        Ok((turn, top))
    }

    fn grade(
        &mut self,
        db: &Backend,
        token: &str,
        grade: &str,
        session: Option<String>,
        paired: bool,
    ) -> Result<Value, String> {
        let rating = rating(grade)?;
        let (turn, top) = self.current(db, token)?;
        let card = turn.card.clone();
        let mut state = top["states"]["current"].clone();
        if let Some(data) = top["card"].get("customData") {
            state["customData"] = data.clone()
        }
        let previous = top["card"]["reps"].as_u64().unwrap_or_default();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(error)?
            .as_millis() as u64;
        let time = db.command("OrbitSync", json!({"action":"answerTime","now":now}))?;
        let stamp = time["stamp"]
            .as_i64()
            .ok_or_else(|| error("Invalid answer time."))?;
        let mut answer = json!({"cardId":card,"currentState":state,"newState":top["states"][grade],
           "rating":grade.to_ascii_uppercase(),"answeredAtMillis":stamp.to_string(),
           "millisecondsTaken":turn.start.elapsed().as_millis().min(60_000) as u64});
        let receipt = if paired || session.is_some() {
            answer["commandId"] = json!(ticket(token));
            db.command("OrbitAnswerCard", answer)?
        } else {
            db.command("AnswerCard", answer)?
        };
        // From here the answer is durable. Do not report a failed save
        // just because a later summary or undo lookup is unavailable.
        self.retire();
        let steps = db.orbit_review_steps().unwrap_or_default();
        if let Some(session) = session {
            self.session.record(session,steps.first().map(|s|*s as u64),ticket(token),
                json!({"id":stamp,"cardId":card.parse::<i64>().ok(),"rating":rating,"operationId":receipt["operationId"]}),paired);
        }
        let result = json!({"steps":steps,"card":card,"previous":previous});
        if let Some(store) = db
            .storage
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_mut()
        {
            let _ = store.history.grade(db, &result, grade);
        }
        Ok(result)
    }
}
