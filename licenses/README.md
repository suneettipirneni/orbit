# Distribution license texts

These are unmodified license texts downloaded from their publishers. Exact URLs
and SHA-256 hashes are recorded in `sources.json`. They ship in the Mac app's
`Contents/Resources/licenses` directory alongside dependency notices.

- `AGPL-3.0.txt`: complete GNU Affero General Public License version 3 for the
  Anki-derived native components. Upstream's declaration and component-specific
  attribution remain in the native notices. This text does not replace the
  corresponding-source delivery requirement.
- `Apache-2.0.txt`: complete Apache License 2.0. In particular, htmlescape 0.3.1's
  published Cargo.toml declares `Apache-2.0 / MIT / MPL-2.0` and author Viktor
  Dahl. Its crate and upstream repository contain no dedicated license text.
  The native notices supply this official Apache alternative with that provenance
  recorded; they do not represent it as a recovered upstream project file.

The difflib source-content comparison is recorded in
`provenance/difflib-0.4.0.json`: every published Rust file and the original
manifest match the pinned upstream revision supplying its license.
The react-remove-scroll-bar source-content comparison is recorded in
`provenance/react-remove-scroll-bar-2.3.8.json`. All four upstream source files
compile byte-for-byte to all twelve published JavaScript files, and the LICENSE
matches the vendored notice. Reproduce from an upstream checkout with
`node apps/desktop/packaging/verify-remove-scroll-source.ts /path/to/checkout`.
The publication commit itself is not claimed: npm's gitHead remains unavailable.
