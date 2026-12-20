// The Node and iOS bridges both call db_command_bytes_inner(). Most
// requests read a screen's rows. A raw UPDATE, however, does not enter
// Anki's usual Collection::transact() path. Without a surrounding save
// the SQLite row is durable while its trigger record lives only in TEMP.
//
//    write --> SQLite changes --> capture + seal --> commit --> reply
//                  |                    |
//                  +------ rollback ----+
//
// Ask SQLite about the compiled statement. WITH can introduce a write
// and RETURNING can produce rows from one. A read must not enter an
// undo-clearing transaction. Skip the extra preparation for the common
// plain SELECT path, which Anki already classifies as a read.
fn orbit_db_request(col: &mut Collection, req: DbRequest) -> Result<DbResult> {
    let write = match &req {
        DbRequest::Query { sql, .. } | DbRequest::ExecuteMany { sql, .. } => {
            col.state.orbit_capture.is_some()
                && !is_dql(sql)
                // Pairing and replay fixtures use VACUUM INTO to copy a
                // consistent snapshot. It writes another file, changes
                // no collection rows and requires SQLite autocommit.
                && !sql.split_ascii_whitespace().next()
                    .is_some_and(|word| word.eq_ignore_ascii_case("vacuum"))
                && !col.storage.db.prepare_cached(sql)?.readonly()
        }
        // These control an outer transaction. Each enclosed write gets
        // a nested savepoint. Rolling back the outer transaction removes
        // its edits and all of their outbox entries together.
        DbRequest::Begin | DbRequest::Commit | DbRequest::Rollback => false,
    };
    if write {
        col.transact_no_undo(|col| execute_db_request(col, req))
    } else {
        execute_db_request(col, req)
    }
}
