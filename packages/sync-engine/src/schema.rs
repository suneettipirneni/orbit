//! A host declares its encrypted record shapes and public write policies
//! together. The two lists serve different purposes.
//!
//! ```text
//!                            +-> keys and fields -> device projection
//! application -> Schema -----|
//!                            +-> operation rules -> relay decisions
//!                                                -> device markers
//! ```
//!
//! One operation may change several records. The relay sees the operation
//! marker and opaque version claims, never the encrypted fields. A device
//! must still check the decrypted rows against the marker before replay.
//! A schema change alone cannot grant the relay new visibility.

mod bindings;
mod projection;

use crate::policy::{self, Rules};
pub use bindings::Bindings;
use projection::identifier;
pub use projection::{blob, integer, real, scalar, table, text, Column, Columns, Table, TableName};
use std::collections::HashSet;

pub struct Schema {
    entities: Vec<Table>,
    rules: Rules,
}

impl Schema {
    /// Validate the full registry before opening the writer or generating
    /// offline bindings. Every host uses the same checks in both paths.
    pub fn new(tables: impl IntoIterator<Item = Table>, rules: Rules) -> Result<Self, String> {
        let schema = Self {
            entities: tables.into_iter().collect(),
            rules,
        };
        schema.validate()?;
        Ok(schema)
    }

    fn validate(&self) -> Result<(), String> {
        policy::validate(self.rules).map_err(|_| "Invalid operation registry")?;
        let mut names = HashSet::new();
        for rule in self.rules {
            if !identifier(rule.name)
                || rule.name != rule.name.to_ascii_uppercase()
                || !names.insert(rule.name)
            {
                return Err(format!(
                    "Expected a unique uppercase operation name: {}",
                    rule.name
                ));
            }
        }
        let mut seen = HashSet::new();
        for entity in &self.entities {
            entity.validate()?;
            if !seen.insert(entity.name.to_ascii_lowercase()) {
                return Err(format!("Duplicate entity: {}", entity.name));
            }
        }
        if self.entities.is_empty() {
            return Err("Expected at least one entity".into());
        }
        Ok(())
    }

    pub(crate) fn rules(&self) -> Rules {
        self.rules
    }
}
