use sync_engine::schema::{integer, scalar, table, text, Table};

pub(super) fn cards() -> Table {
    table("cards")
        .columns([
            integer("id"),
            integer("nid"),
            integer("did"),
            integer("ord"),
            integer("mod"),
            integer("usn"),
            integer("type"),
            integer("queue"),
            integer("due"),
            integer("ivl"),
            integer("factor"),
            integer("reps"),
            integer("lapses"),
            integer("left"),
            integer("odue"),
            integer("odid"),
            integer("flags"),
            text("data"),
        ])
        .primary_key(["id"])
}

pub(super) fn notes() -> Table {
    table("notes")
        .columns([
            integer("id"),
            text("guid"),
            integer("mid"),
            integer("mod"),
            integer("usn"),
            text("tags"),
            text("flds"),
            scalar("sfld"),
            integer("csum"),
            integer("flags"),
            text("data"),
        ])
        .primary_key(["id"])
}

pub(super) fn revlog() -> Table {
    table("revlog")
        .columns([
            integer("id"),
            integer("cid"),
            integer("usn"),
            integer("ease"),
            integer("ivl"),
            integer("lastIvl"),
            integer("factor"),
            integer("time"),
            integer("type"),
        ])
        .primary_key(["id"])
}

pub(super) fn graves() -> Table {
    table("graves")
        .columns([integer("oid"), integer("type"), integer("usn")])
        .primary_key(["oid", "type"])
}
