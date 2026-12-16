//! Generate from trusted declarations at development time. Commit the
//! results with the schema so building a device needs no running relay,
//! schema download, Rust server dependency or network connection.

use super::{projection::Kind, Schema};
use std::fmt::Write;

pub struct Bindings {
    pub rows: String,
    pub markers: String,
    pub typescript: String,
}

impl Schema {
    pub fn bindings(&self) -> Bindings {
        let banner = "// Generated from the server schema. Do not edit by hand.\n";
        let mut rows = format!("{banner}pub const TABLES: &[Table] = &[\n");
        let mut markers = banner.to_string();
        let mut typescript = format!("{banner}export const topics = {{\n");
        for entity in &self.entities {
            let name = &entity.name;
            let columns = entity
                .fields
                .iter()
                .map(|c| c.name)
                .collect::<Vec<_>>()
                .join(",");
            let keys = entity.key.len();
            let binary: Vec<_> = entity
                .fields
                .iter()
                .enumerate()
                .filter_map(|(i, c)| (c.kind == Kind::Blob).then_some(i))
                .collect();
            let topic = &entity.topic;
            writeln!(
                rows,
                "    table({name:?}, {columns:?}, {keys}, &{binary:?}, {topic:?}),"
            )
            .unwrap();
            if let Some(topic) = topic {
                writeln!(typescript, "  {name}: {topic:?},").unwrap();
            }
        }
        rows.push_str("];\n");
        typescript.push_str("} as const;\n");
        typescript.push_str("\nexport type TableName =\n");
        for entity in &self.entities {
            writeln!(typescript, "  | {:?}", entity.name).unwrap();
        }
        typescript.pop();
        typescript.push_str(";\n");
        for rule in self.rules {
            writeln!(
                markers,
                "pub(super) const {}: &str = {:?};",
                rule.name, rule.marker
            )
            .unwrap();
        }
        Bindings {
            rows,
            markers,
            typescript,
        }
    }
}
