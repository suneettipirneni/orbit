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

pub mod authority;
#[cfg(not(target_arch = "wasm32"))]
pub mod blob;
pub mod encoding;
pub mod fragments;
#[cfg(not(target_arch = "wasm32"))]
pub mod log;
#[cfg(not(target_arch = "wasm32"))]
pub mod media;
pub mod policy;
pub mod protocol;
#[cfg(not(target_arch = "wasm32"))]
pub mod schema;
