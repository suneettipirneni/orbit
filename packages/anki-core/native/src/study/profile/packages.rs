//! The trusted host chooses the picker file and private export directory.
//! Neither path is available through OrbitStudy.
use super::*;

pub(super) fn import(db: &Backend, file: PathBuf, scheduling: bool) -> Result<Value, String> {
    if !file
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("apkg"))
        || !metadata(&file)?.is_some_and(|m| m.is_file())
    {
        return Err(error("Choose an Anki deck package (.apkg)."));
    }
    let result = db.command(
        "ImportAnkiPackage",
        json!({"packagePath":file,"options":{
            "withScheduling":scheduling,"withDeckConfigs":true,"updateNotes":2,"updateNotetypes":2
        }}),
    )?;
    let count = |key: &str| result["log"][key].as_array().map_or(0, Vec::len);
    let skipped: usize = ["duplicate", "conflicting", "firstFieldMatch"]
        .into_iter()
        .map(count)
        .sum();
    Ok(json!({"added":count("new"),"skipped":skipped}))
}

fn find<'a>(tree: &'a Value, id: &str) -> Option<&'a str> {
    for deck in tree.as_array()? {
        if deck["deckId"] == id {
            return deck["name"].as_str();
        }
        if let Some(name) = find(&deck["children"], id) {
            return Some(name);
        }
    }
    None
}

pub(super) fn export(db: &Backend, directory: PathBuf, id: String) -> Result<Value, String> {
    let tree = db.decks()?;
    let name = find(&tree, &id).ok_or_else(|| error("Deck not found."))?;
    let temp = tempfile::Builder::new()
        .prefix("orbit-export-")
        .tempdir_in(directory)
        .map_err(error)?;
    let path = temp
        .path()
        .join(format!("{}.apkg", name.replace(['/', '\\', ':'], "-")));
    db.command(
        "ExportAnkiPackage",
        json!({"outPath":path,"options":{
        "withScheduling":true,"withDeckConfigs":true,"withMedia":true
    },"limit":{"deckId":id}}),
    )?;
    let _ = temp.keep();
    Ok(json!({"path":path}))
}
