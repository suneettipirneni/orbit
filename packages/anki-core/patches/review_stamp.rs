//! A review's timestamp is also its primary key. Anki's normal collision
//! fallback picks max(id) + 1, which could be tomorrow if a peer's clock
//! runs fast. Both the reviewer and bulk grading hold the collection lock
//! while choosing the first available millisecond and saving the answer.
//! Independent offline devices can still collide. Replay reconciles their
//! timestamps in server order.

use rusqlite::{Connection, Error::InvalidQuery, Result};

pub fn local_stamp(db: &Connection, mut stamp: i64) -> Result<i64> {
    let mut query = db.prepare_cached("SELECT id FROM revlog WHERE id >= ? ORDER BY id")?;
    let mut rows = query.query([stamp])?;
    while let Some(row) = rows.next()? {
        if row.get::<_, i64>(0)? != stamp {
            break;
        }
        stamp = stamp.checked_add(1).ok_or(InvalidQuery)?;
    }
    Ok(stamp)
}
