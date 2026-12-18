use sync_engine::schema::{integer, table, text, Table};

pub(super) fn orbit_sets() -> Table {
    table("orbit_sets")
        .columns([text("id"), text("name"), integer("deleted_at")])
        .primary_key(["id"])
        .notify("studySets")
}

// A card can belong to many sets. Each membership has its own identity.
pub(super) fn orbit_set_cards() -> Table {
    table("orbit_set_cards")
        .columns([
            text("set_id"),
            text("guid"),
            integer("ord"),
            integer("included"),
        ])
        .primary_key(["set_id", "guid", "ord"])
        .notify("studySets")
}

pub(super) fn orbit_resolutions() -> Table {
    table("orbit_resolutions")
        .columns([text("id"), text("choice"), text("version")])
        .primary_key(["id"])
}
