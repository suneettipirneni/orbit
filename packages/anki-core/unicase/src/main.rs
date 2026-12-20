use std::hash::{Hash, Hasher};
use std::io::{self, Write};

// unicase 2.6.0 hashes the exact folded UTF-8 sequence. Capture those bytes
// through its public Hash implementation instead of copying private tables.
#[derive(Default)]
struct FoldBytes(Vec<u8>);
impl Hasher for FoldBytes {
    fn finish(&self) -> u64 {
        0
    }
    fn write(&mut self, bytes: &[u8]) {
        self.0.extend_from_slice(bytes);
    }
}
fn main() -> io::Result<()> {
    let mut output = io::BufWriter::new(io::stdout().lock());
    for scalar in 0..=0x10ffff {
        if let Some(character) = char::from_u32(scalar) {
            let original = character.to_string();
            let mut folded = FoldBytes::default();
            unicase::UniCase::unicode(&original).hash(&mut folded);
            if folded.0 != original.as_bytes() {
                output.write_all(original.as_bytes())?;
                output.write_all(&folded.0)?;
                output.write_all(b"\n")?;
            }
        }
    }
    output.flush()
}
