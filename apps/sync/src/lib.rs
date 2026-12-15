//! Both the relay and the offline binding generator use this declaration.
//! Neither entry point should have a private copy of the application rules.
mod policies;
#[cfg(not(target_arch = "wasm32"))]
pub mod schema;
#[cfg(target_arch = "wasm32")]
mod worker;
