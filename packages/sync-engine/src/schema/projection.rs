//! A table describes the portable part of a record. A device can back it
//! with a physical table, a view or a projection of another record.
//!
//! ```text
//!     table(name) -> columns([...]) -> primary_key([...]) -> Table
//!                                                            |
//!                                                      optional topic
//! ```
//!
//! The intermediate types make it impossible to register a table before
//! declaring columns and a key. Validation checks names across those lists.

use std::collections::HashSet;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Kind {
    Integer,
    Text,
    Blob,
    Real,
    Scalar,
}

pub struct Column {
    pub(super) name: &'static str,
    pub(super) kind: Kind,
}

pub fn integer(name: &'static str) -> Column {
    Column {
        name,
        kind: Kind::Integer,
    }
}

pub fn text(name: &'static str) -> Column {
    Column {
        name,
        kind: Kind::Text,
    }
}

pub fn blob(name: &'static str) -> Column {
    Column {
        name,
        kind: Kind::Blob,
    }
}

pub fn real(name: &'static str) -> Column {
    Column {
        name,
        kind: Kind::Real,
    }
}

/// A legacy value whose representation can vary from one row to the next.
/// It has no stable identity representation and cannot be part of a key.
pub fn scalar(name: &'static str) -> Column {
    Column {
        name,
        kind: Kind::Scalar,
    }
}

pub struct TableName(&'static str);
pub struct Columns {
    name: &'static str,
    fields: Vec<Column>,
}

pub struct Table {
    pub(super) name: &'static str,
    pub(super) fields: Vec<Column>,
    pub(super) key: Vec<&'static str>,
    pub(super) topic: Option<&'static str>,
}

/// Begin a sync projection. This description never executes SQL.
///
/// ```
/// use sync_engine::schema::{table, integer, text};
/// let line = table("lines")
///     .columns([integer("order_id"), integer("position"), text("label")])
///     .primary_key(["order_id", "position"])
///     .notify("orders");
/// ```
///
/// A table that has no identity cannot be registered.
///
/// ```compile_fail
/// use sync_engine::schema::{table, text, Table};
/// let missing_key: Table = table("drafts").columns([text("title")]);
/// ```
pub fn table(name: &'static str) -> TableName {
    TableName(name)
}

impl TableName {
    pub fn columns(self, fields: impl IntoIterator<Item = Column>) -> Columns {
        Columns {
            name: self.0,
            fields: fields.into_iter().collect(),
        }
    }
}

impl Columns {
    /// The wire format puts key values first. Reject an accidental change in
    /// their order instead of silently assigning a record a new identity.
    pub fn primary_key(self, key: impl IntoIterator<Item = &'static str>) -> Table {
        Table {
            name: self.name,
            fields: self.fields,
            key: key.into_iter().collect(),
            topic: None,
        }
    }
}

pub(super) fn identifier(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphabetic())
        && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

impl Table {
    /// Notify readers of a group without publishing individual record keys.
    /// Use this for keys that contain private text, even on the same device.
    pub fn notify(mut self, topic: &'static str) -> Self {
        self.topic = Some(topic);
        self
    }

    pub(super) fn validate(&self) -> Result<(), String> {
        let name = self.name;
        if !identifier(name) || self.topic.is_some_and(|t| !identifier(t)) {
            return Err(format!("Invalid table name or topic for {name}"));
        }
        let mut seen = HashSet::new();
        for field in &self.fields {
            if !identifier(field.name) || !seen.insert(field.name.to_ascii_lowercase()) {
                return Err(format!("Invalid or duplicate field: {name}.{}", field.name));
            }
        }
        if self.key.is_empty() || self.key.len() >= self.fields.len() {
            return Err(format!("Expected a primary key and a payload for {name}"));
        }
        for (key, field) in self.key.iter().zip(&self.fields) {
            if *key != field.name || !matches!(field.kind, Kind::Integer | Kind::Text) {
                return Err(format!(
                    "Expected leading integer or text key: {name}.{key}"
                ));
            }
        }
        Ok(())
    }
}
