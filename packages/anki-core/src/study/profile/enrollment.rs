//! Create one private profile and a separate public upload plan. Never
//! serialize the Keychain records into the plan or the profile directory.
use super::{
    files::Checked,
    objects::{self, Writer},
    snapshot::{Invite, Link},
};
use crate::media::{
    crypto::{digest, valid_digest},
    seed_chunk,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    rand::{SecureRandom, SystemRandom},
    signature::{Ed25519KeyPair, KeyPair},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, path::Path};

fn random() -> Checked<[u8; 32]> {
    let mut bytes = [0; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "Randomness unavailable.")?;
    Ok(bytes)
}
pub(super) fn token() -> Checked<String> {
    Ok(hex::encode(random()?))
}

fn signer(seed: &[u8]) -> Checked<Ed25519KeyPair> {
    Ed25519KeyPair::from_seed_unchecked(seed).map_err(|_| "Invalid enrollment signing key.".into())
}

// Same newline-delimited certificate as apps/sync/pairing/membership.ts.
// An invitation delegates one claim to the key derived from its token.
fn grant(signer: &Ed25519KeyPair, role: &str, client: &str, token: &str) -> Checked<Value> {
    if !valid_digest(token) {
        return Err("Invalid enrollment credential.".into());
    }
    let verifier = digest(token.as_bytes());
    let delegate = if role == "invite" {
        hex::encode(self::signer(&hex::decode(token)?)?.public_key())
    } else {
        String::new()
    };
    let generation = hex::encode(signer.public_key());
    let message = format!("Orbit/membership/v1\n{generation}\n{role}\n{verifier}\n{delegate}\n");
    let signature = hex::encode(signer.sign(message.as_bytes()));
    Ok(
        json!({"role":role,"client":client,"verifier":verifier,"delegate":delegate,"signature":signature}),
    )
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Owner {
    signing_seed: String,
    owner: String,
    invite: Invite,
}
impl Owner {
    pub fn material(mut self, renew: bool) -> Checked<Value> {
        if renew {
            self.invite.token = token()?;
        }
        let key = signer(&STANDARD.decode(&self.signing_seed)?)?;
        let proof = grant(&key, "invite", "invitation", &self.invite.token)?;
        Ok(
            json!({"ownerId":&digest(self.owner.as_bytes())[..16],"ownerToken":self.owner,
            "verifier":proof["verifier"],"proof":proof,"invite":self.invite}),
        )
    }
}

pub(super) fn publish(
    profile: &Path,
    directory: &Path,
    key: String,
    url: String,
    client: &str,
) -> Checked<Value> {
    let secret = random()?;
    let mut writer = Writer {
        directory,
        secret: &secret,
        ids: vec![],
    };
    let mut media = vec![];
    for entry in fs::read_dir(profile.join("collection.media"))? {
        media.push(writer.store(&entry?.path())?);
    }
    objects::inventory(profile, &media)?;
    let database = writer.store(&profile.join("collection.anki2"))?;
    let bytes =
        serde_json::to_vec(&json!({"version":1,"key":key,"database":database,"media":media}))?;
    let manifest = writer.put(bytes, seed_chunk::MANIFEST)?;
    let seed = random()?;
    let signing = signer(&seed)?;
    let invite = Invite {
        version: 2,
        url: url.clone(),
        token: token()?,
        manifest,
        secret: STANDARD.encode(secret),
        base: None,
    };
    let link = Link {
        key,
        url,
        token: token()?,
        seed_key: Some(hex::encode(secret)),
    };
    let owner = Owner {
        signing_seed: STANDARD.encode(seed),
        owner: token()?,
        invite,
    };
    let grants = [
        grant(&signing, "owner", "owner", &owner.owner)?,
        grant(&signing, "device", client, &link.token)?,
        grant(&signing, "invite", "invitation", &owner.invite.token)?,
    ];
    let plan = json!({"generation":hex::encode(signing.public_key()),"manifest":owner.invite.manifest,"grants":grants,"ids":writer.ids});
    Ok(json!({"plan":plan,"owner":owner,"link":link}))
}
