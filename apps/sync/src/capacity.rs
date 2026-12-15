use std::env;
use sync_engine::log::Log;

pub fn configure(log: &Log, name: &str) -> Result<(), Box<dyn std::error::Error>> {
    let Some(raw) = env::var_os(name) else {
        return Ok(());
    };
    let bytes = raw
        .to_str()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|n| *n > 0)
        .ok_or_else(|| format!("{name} requires a positive byte count."))?;
    let effective = log.limit(bytes)?;
    eprintln!("{name} effective database limit: {effective} bytes");
    Ok(())
}
