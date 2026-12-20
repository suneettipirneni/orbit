//! Decode Anki's packed IDs directly. A page needs only its own decimal
//! strings, even when the query matched the entire collection.
use crate::{error, rpc, run_rpc, Backend, Result, Rpc};
use anki_proto::search::SearchResponse;
use prost::Message;
use serde::Deserialize;
use serde_json::{json, Value};

pub(crate) fn ids(db: &Backend, rpc: &Rpc, input: Value) -> Result<Vec<i64>, String> {
    let bytes = run_rpc(db, rpc, &input.to_string())?;
    Ok(SearchResponse::decode(bytes.as_slice()).map_err(error)?.ids)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    notes: bool,
    input: Value,
    page: usize,
    page_size: usize,
}

pub(crate) fn page(db: &Backend, json: &str) -> Result<String, String> {
    let Page {
        notes,
        input,
        page,
        page_size,
    } = serde_json::from_str(json).map_err(error)?;
    if page_size == 0 {
        return Err(error("Invalid search page size."));
    }
    let method = rpc(if notes { "SearchNotes" } else { "SearchCards" })?;
    let ids = ids(db, method, input)?;
    let total = ids.len();
    let page = page.min(total.saturating_sub(1) / page_size);
    let rows: Vec<_> = ids
        .iter()
        .skip(page * page_size)
        .take(page_size)
        .map(i64::to_string)
        .collect();
    Ok(json!({"page":page, "total":total, "ids":rows}).to_string())
}
