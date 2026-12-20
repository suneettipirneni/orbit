//! Issue UI notifications only for completed commands. Keep the host out
//! of the business of classifying requests or decoding individual cards.
use super::{review::Command, *};

#[derive(Default, Serialize)]
struct Effects {
    tables: &'static [&'static str],
    widgets: bool,
    media: bool,
    priority: Option<Value>,
}

pub(super) fn run(db: &Backend, mut input: Value, paired: bool) -> Result<String, String> {
    use Request::*;
    input
        .as_object_mut()
        .ok_or_else(|| error("Invalid study request."))?
        .insert("paired".into(), json!(paired));
    let request = serde_json::from_value(input).map_err(error)?;
    let mut effects = Effects::default();
    match &request {
        Review {
            command: Command::Grade { .. } | Command::Undo { .. },
            ..
        }
        | ChangeStudyCards { .. }
        | UndoStudyChanges { .. } => {
            effects.tables = &["timeline"];
            effects.widgets = true;
        }
        Review {
            command: Command::Bury { .. },
            ..
        }
        | Deletion {
            revision: Some(_), ..
        }
        | SubmitDeck { .. } => effects.widgets = true,
        SubmitNote { .. } => {
            effects.widgets = true;
            effects.media = paired;
        }
        EditMembership { .. } => effects.tables = &["orbit_sets", "timeline"],
        ClearHistory => effects.tables = &["timeline"],
        _ => {}
    }
    let mut value = execute(db, request)?;
    effects.priority = value.as_object_mut().and_then(|o| o.remove("priority"));
    // Keep the original JSON payload intact through the native bridge,
    // including 64-bit identifiers and non-object results.
    Ok(json!({"result":value.to_string(),"effects":effects}).to_string())
}

// Aggregate the same home reads used by TypeScript. The extension sees
// only totals. Calendar boundaries come from the device's local calendar.
pub(super) fn widget(
    db: &Backend,
    today: i64,
    cutoff: i64,
    boundaries: Vec<i64>,
) -> Result<Value, String> {
    if boundaries.len() != 8 || boundaries[7] != cutoff * 1000 {
        return Err(error("Invalid study week."));
    }
    let tree = db.decks()?;
    let sum = |key: &str| {
        tree.as_array()
            .into_iter()
            .flatten()
            .filter_map(|d| d[key].as_u64())
            .sum::<u64>()
    };
    let days = execute(
        db,
        Request::ReviewDays {
            boundaries: boundaries.clone(),
        },
    )?;
    let answers: Vec<u64> = days
        .as_array()
        .into_iter()
        .flatten()
        .map(|day| {
            day["ratings"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_u64)
                .sum()
        })
        .collect();
    let rows = execute(db, Request::ScheduledCounts { today, cutoff })?;
    let mut forecast = [0; 7];
    for row in rows.as_array().into_iter().flatten() {
        if let Some(slot) = row[0].as_u64().and_then(|n| forecast.get_mut(n as usize)) {
            *slot = row[1].as_u64().unwrap_or_default();
        }
    }
    Ok(
        json!({"dayStart":boundaries[6]/1000,"nextDay":cutoff,"newCards":sum("newCount"),
        "learning":sum("learnCount"),"review":sum("reviewCount"),"answers":answers,
        "studySeconds":days[6]["milliseconds"].as_u64().unwrap_or_default()/1000,"forecast":forecast}),
    )
}
