//! Count the answers currently reflected in the local schedule. An offline
//! answer appears in revlog immediately. If the server accepts a competing
//! answer, replay replaces the row. The saved alternative in conflict history
//! must never add a second grade or inflate the time spent studying.

use rusqlite::{Connection, Error, Result};
use serde_json::{json, Value};

pub(super) fn totals(db: &Connection, boundaries: &[i64]) -> Result<Value> {
    // The caller uses its calendar and scheduler cutoff to supply timestamps
    // in milliseconds. A study day can span 23 or 25 hours as clocks change.
    //
    //     start  [ yesterday )  cutoff  [ today )  next cutoff
    //
    // revlog.id is the answer timestamp and primary key. Each pair of
    // boundaries lets SQLite scan just that day's rows, including the first
    // instant and excluding the next day. Manual rescheduling has ease 0.
    if boundaries.len() < 2 || boundaries.windows(2).any(|w| w[0] >= w[1]) {
        return Err(Error::InvalidQuery);
    }
    let mut query = db.prepare_cached(
        "SELECT ease, count(*), sum(time) FROM revlog
         WHERE id >= ?1 AND id < ?2 AND ease BETWEEN 1 AND 4 GROUP BY ease",
    )?;
    let mut days = Vec::with_capacity(boundaries.len() - 1);
    for window in boundaries.windows(2) {
        let mut rows = query.query([window[0], window[1]])?;
        let mut ratings = [0_i64; 4];
        let mut milliseconds = 0_i64;
        while let Some(row) = rows.next()? {
            let grade: usize = row.get(0)?;
            ratings[grade - 1] = row.get(1)?;
            milliseconds += row.get::<_, i64>(2)?;
        }
        days.push(json!({ "ratings": ratings, "milliseconds": milliseconds }));
    }
    Ok(Value::Array(days))
}
