//! A durable, ordered log for encrypted operations. The application
//! supplies the mapping from public wire markers to conflict policies.
//! The engine has no entity schema, account system or network listener.
//!
//!   application                         engine
//!   authenticate -> decode -> exchange -> deduplicate + decide + append
//!                             ^                      |
//!                             +-- bounded page <--- commit -> wake readers
//!
//! Keep the log handle alive across requests. Clones share the writer
//! lock and the committed head. Use a separate database per stream.

mod authority;
pub mod blob;
pub mod encoding;
mod fragments;
pub mod log;
pub mod media;
pub mod policy;
pub mod protocol;
pub mod schema;
