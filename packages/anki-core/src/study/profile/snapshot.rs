//! The host fetches missing ciphertext only. Planning and installation
//! independently authenticate the manifest, so neither a stale plan nor a
//! replaced cache entry can authorize a write.
use super::{
    files::{self, Checked},
    objects::{self, Entry},
    Receipt,
};
use crate::media::{crypto::valid_digest, seed_chunk};
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::hmac;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

#[derive(Deserialize, Serialize)]
pub(super) struct Invite {
    pub version: u8,
    pub url: String,
    pub token: String,
    pub manifest: String,
    pub secret: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct Confirmation {
    base: String,
    #[serde(flatten)]
    receipt: Receipt,
}

#[derive(Deserialize)]
struct Manifest {
    confirmed: Option<Confirmation>,
    version: u8,
    key: String,
    predecessor: Option<String>,
    database: Entry,
    media: Vec<Entry>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Link {
    pub key: String,
    pub token: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seed_key: Option<String>,
}

#[derive(Deserialize)]
struct History {
    paused: bool,
    key: String,
    collection: Receipt,
    media: Receipt,
}

impl History {
    fn verify(&self, next: &Manifest) -> Checked<()> {
        let message = format!(
            "Orbit/rotation/v1\n{}\n{}\n{}\n{}\n{}",
            next.key,
            self.collection.cursor,
            self.collection.checkpoint,
            self.media.cursor,
            self.media.checkpoint
        );
        let key = hmac::Key::new(hmac::HMAC_SHA256, self.key.as_bytes());
        let tag = next
            .predecessor
            .as_deref()
            .filter(|v| valid_digest(v))
            .and_then(|v| hex::decode(v).ok());
        if next.key == self.key
            || !tag.is_some_and(|tag| hmac::verify(&key, message.as_bytes(), &tag).is_ok())
        {
            return Err(
                "The invitation doesn’t match this collection’s last sync. Check with the owner."
                    .into(),
            );
        }
        Ok(())
    }
}

#[derive(Deserialize)]
pub(super) struct Download {
    pub(super) invite: Invite,
    pub(super) cache: PathBuf,
    previous: Option<History>,
    rebuild: Option<Rebuild>,
}
#[derive(Deserialize)]
struct Rebuild {
    source: PathBuf,
    old: Link,
}

impl Download {
    pub fn source(&self) -> Option<&std::path::Path> {
        self.rebuild.as_ref().map(|r| r.source.as_path())
    }

    // The host may cache untrusted bytes. Authenticate every object
    // again at installation, even after a successful planning pass.
    pub fn run(&self, stage: Option<PathBuf>, link_only: bool) -> Checked<Value> {
        let invite = &self.invite;
        files::directory(&self.cache)?;
        let secret = STANDARD.decode(&invite.secret)?;
        if secret.len() != 32
            || !valid_digest(&invite.manifest)
            || !valid_digest(&invite.token)
            || !matches!(invite.version, 1 | 2)
        {
            return Err("Invalid Orbit invitation.".into());
        }
        let Some(bytes) = objects::read(&self.cache, &invite.manifest) else {
            if stage.is_some() {
                return Err("Missing snapshot manifest.".into());
            }
            return Ok(json!({"missing":[invite.manifest]}));
        };
        let plain = seed_chunk::decrypt(bytes, &invite.manifest, &secret, seed_chunk::MANIFEST)?;
        let manifest: Manifest =
            serde_json::from_slice(&plain).map_err(|_| "Invalid snapshot manifest.")?;
        if manifest.version != 1
            || !valid_digest(&manifest.key)
            || manifest.key == invite.token
            || manifest.database.name != "collection.anki2"
            || manifest.database.deferred()
            || manifest.confirmed.as_ref().map(|c| &c.base) != invite.base.as_ref()
        {
            return Err("Unsupported snapshot or incorrect enrollment.".into());
        }
        if let Some(c) = &manifest.confirmed {
            if !valid_digest(&c.base)
                || !(1..=9_007_199_254_740_991).contains(&c.receipt.cursor)
                || !valid_digest(&c.receipt.checkpoint)
            {
                return Err("Invalid snapshot receipt.".into());
            }
        }
        if let Some(history) = &self.previous {
            history.verify(&manifest)?;
        }
        let deferred = manifest
            .media
            .iter()
            .filter(|entry| entry.deferred())
            .count();
        let link = Link {
            key: manifest.key,
            token: invite.token.clone(),
            url: invite.url.clone(),
            // Even eager files can need the original chunks after a deletion.
            seed_key: manifest
                .media
                .iter()
                .any(|entry| entry.size > 0)
                .then(|| hex::encode(&secret)),
        };
        if let Some(rebuild) = &self.rebuild {
            let old = &rebuild.old;
            if manifest.confirmed.is_none()
                || old.key != link.key
                || old.url != link.url
                || (old.seed_key.is_some() && old.seed_key != link.seed_key)
            {
                return Err("Choose a confirmed snapshot from the same enrollment.".into());
            }
        }
        let mut missing = Vec::new();
        if !link_only {
            for entry in std::iter::once(&manifest.database)
                .chain(manifest.media.iter().filter(|_| self.rebuild.is_none()))
            {
                entry.validate()?;
                if stage.is_none() && !entry.deferred() {
                    missing.extend(
                        entry
                            .chunks
                            .iter()
                            .filter(|id| objects::read(&self.cache, id).is_none()),
                    );
                }
            }
        }
        if let Some(folder) = stage {
            files::directory(&folder)?;
            if self.previous.as_ref().is_some_and(|h| h.paused) {
                files::pause(&folder, Some(true))?;
            }
            manifest.database.install(&folder, &self.cache, &secret)?;
            if let Some(rebuild) = &self.rebuild {
                files::stranded(&rebuild.source, &folder)?;
            } else {
                let media = folder.join("collection.media");
                fs::create_dir(&media)?;
                for entry in &manifest.media {
                    entry.install(&media, &self.cache, &secret)?;
                }
                for entry in manifest.media.iter().filter(|e| e.deferred()) {
                    fs::remove_file(media.join(&entry.name))?;
                }
                objects::inventory(&folder, &manifest.media)?;
            }
            if self.rebuild.is_some() || deferred > 0 {
                let response = crate::media::invoke(&json!({"action":"status","directory":folder.join("collection.media"),"key":link.key}).to_string())?;
                if self.rebuild.is_none()
                    && serde_json::from_str::<Value>(&response)?["seedRemaining"] != deferred
                {
                    return Err("Couldn’t prepare the attachment queue.".into());
                }
            }
        }
        Ok(json!({"missing":missing,"link":link,"confirmed":manifest.confirmed}))
    }
}
