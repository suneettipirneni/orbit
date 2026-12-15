use sync_engine::schema::{blob, integer, scalar, table, text, Table};

pub(super) fn decks() -> Table {
    table("decks")
        .columns([
            integer("id"),
            text("name"),
            integer("mtime_secs"),
            integer("usn"),
            blob("common"),
            blob("kind"),
        ])
        .primary_key(["id"])
}

pub(super) fn config() -> Table {
    table("config")
        .columns([
            text("key"),
            integer("usn"),
            integer("mtime_secs"),
            blob("val"),
        ])
        .primary_key(["key"])
}

// A virtual record from approved settings. Keep saved-search names out of notifications.
pub(super) fn library() -> Table {
    table("library")
        .columns([text("group_name"), text("item_name"), scalar("value")])
        .primary_key(["group_name", "item_name"])
        .notify("library")
}

pub(super) fn deck_config() -> Table {
    table("deck_config")
        .columns([
            integer("id"),
            text("name"),
            integer("mtime_secs"),
            integer("usn"),
            blob("config"),
        ])
        .primary_key(["id"])
}

pub(super) fn notetypes() -> Table {
    table("notetypes")
        .columns([
            integer("id"),
            text("name"),
            integer("mtime_secs"),
            integer("usn"),
            blob("config"),
        ])
        .primary_key(["id"])
}

pub(super) fn fields() -> Table {
    table("fields")
        .columns([
            integer("ntid"),
            integer("ord"),
            text("name"),
            blob("config"),
        ])
        .primary_key(["ntid", "ord"])
}

pub(super) fn templates() -> Table {
    table("templates")
        .columns([
            integer("ntid"),
            integer("ord"),
            text("name"),
            integer("mtime_secs"),
            integer("usn"),
            blob("config"),
        ])
        .primary_key(["ntid", "ord"])
}

pub(super) fn tags() -> Table {
    table("tags")
        .columns([
            text("tag"),
            integer("usn"),
            integer("collapsed"),
            blob("config"),
        ])
        .primary_key(["tag"])
}
