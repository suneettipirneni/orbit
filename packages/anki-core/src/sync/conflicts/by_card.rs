//! A card's review log answers "what counted?". A second lookup answers
//! "what else did I try while offline?". Inserting the second answer into
//! revlog just to display it would make statistics count a review twice.
//!
//! The relay sees sealed packets. Only the paired collection can build
//! this local directory while it has the decrypted changes in memory.
//!
//!     journal cursor     card ID      still open?       show for card 7?
//!        32  Again          7          linked to 34          no
//!        33  note edit    NULL         yes                   no
//!        34  Good           7          yes                   yes (32 + 34)
//!        35  Hard           8          yes                   no
//!
//! The directory only stores the first two columns. The open-conflicts
//! view answers the third question each time. This matters if an offline
//! decision temporarily hides a branch and the server later rejects it.

use super::{decrypt, reviews, Change, Packet};
use rusqlite::{params, Connection, Result};

pub(super) fn record(db: &Connection, cursor: i64, changes: &[Change]) -> Result<()> {
    // Match reviews::preview even for a grade that also buried a sibling.
    // Such a grade can be compared even when an automatic swap is unsafe.
    let cid = reviews::answer(changes).and_then(|entry| entry.after[1].as_i64());
    db.prepare_cached("INSERT INTO orbit_conflict_cards(cursor,cid) VALUES(?1,?2)")?
        .execute(params![cursor, cid])?;
    Ok(())
}

pub(super) fn install(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS orbit_conflict_cards(cursor INTEGER PRIMARY KEY,cid INTEGER);
         CREATE INDEX IF NOT EXISTS orbit_conflicts_by_card ON orbit_conflict_cards(cid,cursor)
           WHERE cid IS NOT NULL;
         CREATE TEMP VIEW IF NOT EXISTS orbit_open_reviews AS
           SELECT d.cid,c.cursor,c.id,c.body FROM orbit_conflict_cards d
           JOIN orbit_open_conflicts c ON c.cursor=d.cursor WHERE d.cid IS NOT NULL;",
    )?;
    // Each journal append and directory entry commit together, even for
    // notes (NULL). So the last cursor tells us exactly where to resume
    // after upgrading an older app. Read it once before writing new rows.
    // A failed upgrade rolls back inside the pairing transaction.
    let last: i64 = db.query_row(
        "SELECT coalesce(max(cursor),0) FROM orbit_conflict_cards",
        [],
        |row| row.get(0),
    )?;
    let mut stmt =
        db.prepare("SELECT cursor,id,body FROM orbit_conflicts WHERE cursor>?1 ORDER BY cursor")?;
    let mut rows = stmt.query([last])?;
    while let Some(row) = rows.next()? {
        let packet = Packet {
            id: row.get(1)?,
            body: row.get(2)?,
        };
        record(db, row.get(0)?, &decrypt(db, &packet)?)?;
    }
    Ok(())
}
