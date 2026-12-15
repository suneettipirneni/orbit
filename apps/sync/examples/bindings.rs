//! Regenerate offline bindings with cargo run --example bindings.
//! Normal builds consume checked-in files, including on iOS and Docker.
#[path = "../src/policies.rs"]
mod policies;
#[path = "../src/schema/mod.rs"]
mod schema;
use std::{fs, path::Path};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let output = schema::schema()?.bindings();
    let packages = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages");
    let check = std::env::args().any(|arg| arg == "--check");
    for (file, data) in [
        ("anki-core/native/src/sync/rows/generated.inc", output.rows),
        (
            "anki-core/native/src/sync/versions/markers.inc",
            output.markers,
        ),
        ("study-sync/src/topics.generated.ts", output.typescript),
    ] {
        let path = packages.join(file);
        if fs::read_to_string(&path).ok().as_ref() == Some(&data) {
            continue;
        }
        if check {
            return Err(
                format!("Stale {file}. Run cargo run --example bindings in apps/sync.").into(),
            );
        }
        fs::write(path, data)?;
    }
    Ok(())
}
