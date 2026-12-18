//! Exercise the public API with an unrelated, encrypted inventory. No
//! application-specific tables should be created by registering a schema.
use sync_engine::{
    log::Log,
    policy::{Policy, Rule, Rules},
    schema::{blob, integer, real, scalar, table, text, Schema, Table},
};

const UPDATE: Rule =
    Rule::new("0123456789abcdef0123456789abcdef", 2, Policy::Conditional).named("UPDATE");
const RULES: Rules = &[UPDATE];

fn item() -> Table {
    table("items")
        .columns([integer("id"), blob("photo")])
        .primary_key(["id"])
}

#[test]
fn devices_get_projections_while_the_relay_stores_only_the_log() {
    let links = table("links")
        .columns([text("tenant"), integer("id"), real("weight")])
        .primary_key(["tenant", "id"])
        .notify("inventory");
    let schema = Schema::new([item(), links], RULES).unwrap();
    let output = schema.bindings();
    assert!(output
        .rows
        .contains(r#"table("items", "id,photo", 1, &[1], None)"#));
    assert!(output
        .rows
        .contains(r#"table("links", "tenant,id,weight", 2, &[], Some("inventory"))"#));
    assert!(output.typescript.contains(r#"links: "inventory""#));
    assert!(output.markers.contains(UPDATE.marker));
    let path = std::env::temp_dir().join(format!("sync-schema-{}.sqlite", std::process::id()));
    std::fs::File::create_new(&path).unwrap();
    drop(Log::open_schema(&path, &schema).unwrap());
    let db = rusqlite::Connection::open(&path).unwrap();
    assert!(db.table_exists(None, "changes").unwrap());
    assert!(!db.table_exists(None, "items").unwrap());
    assert!(!db.table_exists(None, "links").unwrap());
    drop(db);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn registration_rejects_ambiguous_bindings() {
    const OTHER: Rule =
        Rule::new("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 2, Policy::Assign).named("UPDATE");
    assert!(Schema::new([item()], &[]).is_err());
    assert!(Schema::new([item()], &[UPDATE, OTHER]).is_err());
    const INVALID: Rules = &[UPDATE.named("bad")];
    assert!(Schema::new([item()], INVALID).is_err());
    assert!(Schema::new([], RULES).is_err());
    assert!(Schema::new([item(), item()], RULES).is_err());
}

#[test]
fn reject_layouts_the_device_cannot_replay() {
    for invalid in [
        table("illegal-name")
            .columns([integer("id"), text("body")])
            .primary_key(["id"]),
        item().notify("bad topic"),
        table("t")
            .columns([integer("id"), text("ID")])
            .primary_key(["id"]),
        table("t")
            .columns([integer("id"), text("body")])
            .primary_key([]),
        table("t").columns([integer("id")]).primary_key(["id"]),
        table("t")
            .columns([integer("id"), text("body")])
            .primary_key(["unknown"]),
        table("t")
            .columns([text("tenant"), integer("id"), text("body")])
            .primary_key(["id", "tenant"]),
        table("t")
            .columns([blob("id"), text("body")])
            .primary_key(["id"]),
        table("t")
            .columns([scalar("id"), text("body")])
            .primary_key(["id"]),
    ] {
        assert!(Schema::new([invalid], RULES).is_err());
    }
}
