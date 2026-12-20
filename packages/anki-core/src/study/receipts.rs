//! Keep answer receipts beyond Anki's undo stack. A later review can
//! expire an inverse while the original grade still counts in the session.
use super::*;

#[derive(Default)]
pub(super) struct Session {
    id: String,
    incomplete: bool,
    local: Option<String>,
    receipts: Vec<(Option<u64>, Value)>,
}

impl Session {
    pub(super) fn record(
        &mut self,
        session: String,
        step: Option<u64>,
        ticket: String,
        mut entry: Value,
        paired: bool,
    ) {
        if self.id != session {
            *self = Self {
                id: session,
                ..Self::default()
            };
        }
        if !paired {
            self.local = Some(ticket);
            self.incomplete = true;
        } else if entry["operationId"].is_string() {
            self.receipts.push((step, entry.take()));
        } else {
            self.incomplete = true;
        }
    }

    pub(super) fn undo(&mut self, step: Option<u64>) {
        if step.is_some() && self.receipts.last().is_some_and(|(n, _)| *n == step) {
            self.receipts.pop();
        }
    }

    // A receipt proves a tap reached disk. An undo step is stronger:
    // it must still be the latest grade of this exact reviewer.
    pub(super) fn lookup(
        &self,
        db: &Backend,
        session: &str,
        ticket: &str,
        rating: usize,
        paired: bool,
    ) -> Result<Value, String> {
        let reply = db.command(
            "OrbitSync",
            json!({"action":"gradeCommand","commandId":ticket}),
        )?;
        let entry = &reply["entry"];
        if entry["rating"] != rating {
            return Ok(Value::Null);
        }
        let step = if let Some(op) = entry["operationId"].as_str() {
            self.receipts
                .last()
                .filter(|(_, last)| last["operationId"] == op)
                .and_then(|(step, _)| *step)
        } else if !paired && self.local.as_deref() == Some(ticket) {
            entry["step"].as_u64()
        } else {
            None
        };
        let steps = db.orbit_review_steps().unwrap_or_default();
        Ok(
            if session == self.id && step.is_some() && steps.first().map(|s| *s as u64) == step {
                json!(steps)
            } else {
                json!([])
            },
        )
    }

    pub(super) fn progress(&self, db: &Backend, session: &str) -> Result<Value, String> {
        if self.id != session || self.incomplete || self.id.is_empty() {
            return Ok(Value::Null);
        }
        let (mut live, mut retained) = (0, 0);
        for batch in self.receipts.chunks(500) {
            let entries: Vec<_> = batch.iter().map(|(_, e)| e).collect();
            let reply = db.command("OrbitSync", json!({"action":"reviewLog","entries":entries}))?;
            for state in reply["states"]
                .as_array()
                .ok_or_else(|| error("Unexpected review receipt."))?
            {
                match text(state)? {
                    "live" | "covered" | "restored" => live += 1,
                    "conflict" => retained += 1,
                    "missing" => (),
                    _ => return Err(error("Unexpected review receipt.")),
                }
            }
        }
        Ok(json!({"answers":live,"retainedAnswers":retained}))
    }
}
