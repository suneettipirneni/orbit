        // Opening a deck can cross a study-day boundary. Unlike a grade,
        // this normally runs without a savepoint. Keep the local day stamp,
        // restored queues and their outbox entries together so a failed
        // save is retried the next time Anki asks what day it is.
        //
        // If a command already owns a transaction, its final before/after
        // rows describe the entire command. Never split off part of it.
        if self.state.orbit_capture.is_some() && self.storage.db.is_autocommit() {
            self.transact(Op::SkipUndo, |col| {
                col.storage.db.execute(
                    "INSERT INTO temp.orbit_touched(kind,k) VALUES('rollover','[]')",
                    [],
                )?;
                col.for_each_card_in_search(StateKind::Buried, |col, mut card| {
                    card.restore_queue_after_bury_or_suspend();
                    // A regular update_card can also normalize legacy card
                    // data. Only the queue may change under this intent.
                    col.storage.db.execute(
                        "UPDATE cards SET queue=?1 WHERE id=?2",
                        rusqlite::params![card.queue as i8, card.id.0],
                    )?;
                    Ok(())
                })?;
                col.set_last_unburied_day(today)
            })?;
            return Ok(());
        }
