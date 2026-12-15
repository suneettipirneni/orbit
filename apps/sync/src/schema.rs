//! The server owns the ordered projection of each encrypted record.
//! These declarations describe portable fields. Each device owns the
//! physical tables. The relay only stores encrypted changes.
//!
//! Orders here are persistent. A phone may still have an unsent change
//! encoded with last year's field positions. Changing those positions
//! requires a new wire format and a reader for the previous format.

mod catalog;
mod sets;
mod study;

use crate::policies::COLLECTION;
use sync_engine::schema::Schema;

pub fn schema() -> Result<Schema, String> {
    Schema::new(
        [
            study::cards(),
            study::notes(),
            study::revlog(),
            catalog::decks(),
            catalog::config(),
            catalog::library(),
            catalog::deck_config(),
            catalog::notetypes(),
            catalog::fields(),
            catalog::templates(),
            catalog::tags(),
            sets::orbit_sets(),
            sets::orbit_set_cards(),
            sets::orbit_resolutions(),
            study::graves(),
        ],
        COLLECTION,
    )
}
