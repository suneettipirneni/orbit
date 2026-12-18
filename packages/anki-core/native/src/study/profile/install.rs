//! A single, unpublished profile belongs to a dedicated backend. Dropping
//! the handle abandons the plaintext copy, leaving only reusable ciphertext.
//! The platform supplies credentials and performs the final atomic swap.
use super::*;
use snapshot::{Download, Invite, Link};
use tempfile::TempDir;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Mode {
    Fresh,
    Rotate,
    Rebuild,
    Recover,
}

#[derive(Deserialize)]
#[serde(tag = "step", rename_all = "camelCase")]
pub(super) enum Step {
    Begin {
        mode: Mode,
        target: PathBuf,
        invite: Invite,
        old: Option<Link>,
    },
    Plan {
        token: String,
    },
    Stage,
    Probe {
        body: String,
    },
    Accepted,
    Pending,
    Status,
    Apply {
        payload: String,
    },
    Finish {
        old: Option<Link>,
    },
}

#[derive(PartialEq)]
enum Phase {
    Downloading,
    Staged,
    Probing,
    Verified,
    Released,
}

pub(crate) struct Install {
    mode: Mode,
    target: PathBuf,
    download: Download,
    stage: Option<TempDir>,
    previous: Option<Value>,
    receipt: Option<Receipt>,
    phase: Phase,
}

fn open(db: &Backend, folder: &Path, key: &str) -> Result<(), String> {
    db.command(
        "OrbitProfile",
        json!({"action":"open","folder":folder,"required":true,"key":key}),
    )?;
    Ok(())
}

// Use the same preflight before a claim and immediately before handoff.
// Opening the live collection for a rebuild could checkpoint its WAL.
fn history(db: &Backend, folder: &Path, old: Option<&Link>) -> Result<Value, String> {
    let key = &old.ok_or_else(|| error("Missing original link."))?.key;
    check_journal(folder)?;
    open(db, folder, key)?;
    db.command("OrbitStudyStorage", json!({"folder":folder,"paired":true}))?;
    let result = rotation::history(db, folder, key.clone())?;
    db.command("CloseCollection", json!({}))?;
    Ok(result)
}

impl Install {
    fn begin(
        db: &Backend,
        mode: Mode,
        target: PathBuf,
        invite: Invite,
        old: Option<Link>,
    ) -> Result<Self, String> {
        use Mode::*;
        if metadata(&target)?.is_some() != (mode != Fresh) {
            return Err(error(
                "The selected library does not match this installation.",
            ));
        }
        if mode != Fresh && invite.version != 2 {
            return Err(error("Choose a fresh single-use invitation."));
        }
        let mut previous = None;
        let mut rebuild = None;
        match mode {
            Rotate => previous = Some(history(db, &target, old.as_ref())?),
            Recover => check_journal(&target)?,
            Rebuild => {
                let old = old
                    .filter(|old| old.url == invite.url && invite.base.is_some())
                    .ok_or_else(|| error("Choose a confirmed snapshot from the original relay."))?;
                check_journal(&target)?;
                rebuild = Some(json!({"source":target,"old":old}));
            }
            Fresh => {}
        }
        if !crate::media::crypto::valid_digest(&invite.manifest) {
            return Err(error("Invalid snapshot digest."));
        }
        let root = target
            .parent()
            .ok_or_else(|| error("Invalid profile path."))?;
        let cache = root.join(format!(".orbit-{}", invite.manifest));
        fs::create_dir_all(&cache).map_err(error)?;
        files::directory(&cache).map_err(error)?;
        let download = serde_json::from_value(json!({
            "invite":invite, "cache":cache, "previous":previous, "rebuild":rebuild
        }))
        .map_err(error)?;
        Ok(Self {
            mode,
            target,
            download,
            stage: None,
            previous,
            receipt: None,
            phase: Phase::Downloading,
        })
    }

    fn stage(&mut self, db: &Backend) -> Result<Value, String> {
        if self.phase != Phase::Downloading || self.stage.is_some() {
            return Err(error("Snapshot is already staged."));
        }
        if self.mode == Mode::Recover {
            let plan = self.download.run(None, true).map_err(error)?;
            let key = text(&plan["link"]["key"])?;
            check_journal(&self.target)?;
            open(db, &self.target, key)?;
            db.command("CloseCollection", json!({}))?;
            db.command(
                "OrbitMedia",
                json!({
                    "action":"status", "directory":self.target.join("collection.media"), "key":key
                }),
            )?;
            self.phase = Phase::Released;
            return Ok(json!({"link":plan["link"]}));
        }
        let root = self
            .target
            .parent()
            .ok_or_else(|| error("Invalid profile path."))?;
        // The fresh slot is disposable after a force quit. Replacement
        // slots become archives, so they must be unique and never scavenged.
        let mut builder = tempfile::Builder::new();
        if self.mode == Mode::Fresh {
            let slot = root.join(".orbit-install");
            if metadata(&slot)?.is_some() {
                fs::remove_dir_all(slot).map_err(error)?;
            }
            builder.prefix(".orbit-install").rand_bytes(0);
        } else {
            builder.prefix("Orbit Archive ").rand_bytes(16);
        }
        let temp = builder.tempdir_in(root).map_err(error)?;
        let folder = temp.path().to_owned();
        self.stage = Some(temp);
        if let Some(source) = self.download.source() {
            check_journal(source)?;
        }
        let plan = self
            .download
            .run(Some(folder.clone()), false)
            .map_err(error)?;
        open(db, &folder, text(&plan["link"]["key"])?)?;
        db.command("OrbitStudyStorage", json!({"folder":folder,"paired":true}))?;
        db.command(
            "OrbitProfile",
            json!({"action":"verify","confirmed":plan["confirmed"]}),
        )?;
        self.receipt = serde_json::from_value(plan["confirmed"].clone()).map_err(error)?;
        if self.mode == Mode::Rebuild {
            db.command("OrbitSync", json!({"action":"beginRecovery"}))?;
        }
        let account = identifier()?;
        files::write_new(&folder.join("orbit-account"), account.as_bytes()).map_err(error)?;
        self.phase = Phase::Staged;
        Ok(json!({
            "account":account, "link":plan["link"],
            "plan":{"id":identifier()?, "url":plan["link"]["url"],
                    "confirmed":plan["confirmed"], "rebuild":self.mode==Mode::Rebuild}
        }))
    }

    fn probe(&self, body: &str) -> Result<(), String> {
        let receipt = self
            .receipt
            .as_ref()
            .ok_or_else(|| error("No confirmed snapshot."))?;
        if self.phase != Phase::Verified {
            let probe: Value =
                serde_json::from_str(body).map_err(|_| error("Invalid verification request."))?;
            if probe["cursor"] != receipt.cursor
                || probe["checkpoint"] != receipt.checkpoint
                || probe["packets"] != json!([])
            {
                return Err(error("Invalid snapshot verification request."));
            }
        }
        Ok(())
    }

    fn finish(&mut self, db: &Backend, old: Option<Link>) -> Result<Value, String> {
        if self.receipt.is_some() && self.phase != Phase::Verified {
            return Err(error("Verify the snapshot before installing it."));
        }
        self.phase = Phase::Released;
        let stage = self
            .stage
            .take()
            .ok_or_else(|| error("No staged collection."))?;
        if self.mode == Mode::Rebuild {
            db.command("OrbitSync", json!({"action":"finishRecovery"}))?;
            fs::remove_file(stage.path().join("stranded.sqlite")).map_err(error)?;
        }
        db.command("CloseCollection", json!({}))?;
        if let Some(previous) = &self.previous {
            if history(db, &self.target, old.as_ref())? != *previous {
                return Err(error("The paired profile changed during rotation."));
            }
        }
        // After a successful swap this path contains the ORIGINAL library.
        // Transfer cleanup responsibility before handing it to the platform.
        Ok(json!({"stage":stage.keep(),"replace":self.mode!=Mode::Fresh}))
    }
}

pub(super) fn run(db: &Backend, step: Step) -> Result<String, String> {
    use Step::*;
    let mut guard = db
        .install
        .lock()
        .map_err(|_| error("Installation unavailable."))?;
    if let Begin {
        mode,
        target,
        invite,
        old,
    } = step
    {
        if guard.is_some() {
            return Err(error("Installation already in progress."));
        }
        let install = Install::begin(db, mode, target, invite, old)?;
        let cache = json!({"cache":install.download.cache});
        *guard = Some(install);
        return Ok(cache.to_string());
    }
    let state = guard
        .as_mut()
        .ok_or_else(|| error("No installation in progress."))?;
    let reply = match step {
        Plan { token } if state.phase == Phase::Downloading => {
            state.download.invite.token = token;
            let plan = state
                .download
                .run(None, state.mode == Mode::Recover)
                .map_err(error)?;
            json!({"missing":plan["missing"],"manifest":plan["link"].is_null()})
        }
        Stage => state.stage(db)?,
        Probe { body }
            if matches!(
                state.phase,
                Phase::Staged | Phase::Probing | Phase::Verified
            ) =>
        {
            state.probe(&body)?;
            if state.phase != Phase::Verified {
                state.phase = Phase::Probing;
            }
            json!({})
        }
        Accepted if matches!(state.phase, Phase::Probing | Phase::Verified) => {
            state.phase = Phase::Verified;
            json!({})
        }
        Finish { old }
            if matches!(
                state.phase,
                Phase::Staged | Phase::Probing | Phase::Verified
            ) =>
        {
            state.finish(db, old)?
        }
        _ if state.phase != Phase::Verified || state.mode != Mode::Rebuild => {
            return Err(error("Recovery unavailable."))
        }
        Pending => db.command("OrbitSync", json!({"action":"recoveryPending"}))?,
        Status => db.command("OrbitSync", json!({"action":"status"}))?,
        Apply { payload } => return journal::replay(db, &payload),
        _ => return Err(error("Invalid installation step.")),
    };
    Ok(reply.to_string())
}
