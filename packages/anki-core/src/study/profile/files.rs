//! Only trusted host commands select a root. Names from a snapshot must
//! denote exactly one file and never alias an existing entry on disk.
use super::{metadata, Path};
use std::{fs, io::Write};

pub(super) type Checked<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub(super) fn filename(name: &str) -> bool {
    !matches!(name, "" | "." | "..") && !name.contains(['/', '\\', ':', '\0'])
}

pub(super) fn create(path: &Path) -> Checked<fs::File> {
    let mut open = fs::OpenOptions::new();
    open.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open.mode(0o600);
    }
    Ok(open.open(path)?)
}

pub(super) fn open_file(path: &Path) -> Checked<fs::File> {
    let mut open = fs::OpenOptions::new();
    open.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = open.open(path)?;
    if !file.metadata()?.is_file() {
        return Err("Expected a regular file.".into());
    }
    Ok(file)
}

pub(super) fn write_new(path: &Path, bytes: &[u8]) -> Checked<()> {
    let mut out = create(path)?;
    out.write_all(bytes)?;
    out.sync_all()?;
    Ok(())
}

pub(super) fn directory(path: &Path) -> Checked<()> {
    if !path.symlink_metadata()?.is_dir() {
        return Err("Invalid snapshot directory.".into());
    }
    Ok(())
}

pub(super) fn copy(source: &Path, target: &Path) -> Checked<()> {
    let meta = source.symlink_metadata()?;
    if meta.is_dir() {
        fs::create_dir(target)?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            copy(&entry.path(), &target.join(entry.file_name()))?;
        }
    } else if meta.is_file() {
        fs::copy(source, target)?;
    } else {
        return Err("Restore the original profile files first.".into());
    }
    Ok(())
}

// Never open the source during a rebuild. A force quit can leave durable
// grades in a WAL. SQLite will reconstruct the shared memory index.
pub(super) fn stranded(source: &Path, stage: &Path) -> Checked<()> {
    for name in ["collection.media", "orbit-media"] {
        directory(&source.join(name))?;
        copy(&source.join(name), &stage.join(name))?;
    }
    for suffix in ["", "-wal", "-journal"] {
        let path = source.join(format!("collection.anki2{suffix}"));
        if !suffix.is_empty() && !path.try_exists()? {
            continue;
        }
        if !path.symlink_metadata()?.is_file() {
            return Err("Restore the original paired database first.".into());
        }
        copy(&path, &stage.join(format!("stranded.sqlite{suffix}")))?;
    }
    if pause(source, None)? {
        pause(stage, Some(true))?;
    }
    Ok(())
}

// A missing marker permits transfers. Other errors must fail closed.
pub(super) fn pause(folder: &Path, value: Option<bool>) -> Checked<bool> {
    let path = folder.join("orbit-sync.paused");
    let present = match path.symlink_metadata() {
        Ok(_) => true,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(e.into()),
    };
    match value {
        Some(true) if !present => write_new(&path, &[])?,
        Some(false) if present => fs::remove_file(&path)?,
        _ => {}
    }
    Ok(value.unwrap_or(present))
}

pub(super) fn ready(folder: &Path, names: &[String]) -> bool {
    let media = folder.join("collection.media");
    names.len() <= 64
        && names.iter().all(|name| {
            filename(name)
                && matches!(metadata(&media.join(name)), Ok(Some(m)) if m.is_file() && m.len() > 0)
        })
}
