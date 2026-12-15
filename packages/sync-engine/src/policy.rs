//! Rules are chosen by the host, never deserialized from a request.
//! A marker identifies a format the host already understands. It cannot
//! introduce arbitrary merge code or grant itself a more permissive rule.
//! Clients with the encryption key independently check the claimed rule
//! against the plaintext before applying the server's decision.

/// How the log handles a proposal that cites an older resource version.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Policy {
    /// Every parent must match. Some historical operations have no claims.
    Conditional,
    /// Same comparison, with at least one mandatory claim.
    RequireParents,
    /// One assignment that can be applied over a more recent value.
    Assign,
    /// One or more independently replayable additions.
    Additive,
    /// Check one parent without consuming it. A later exclusive edit can
    /// still build on that same parent.
    CheckOnly,
    /// Check the lifetime and contents of an enclosing resource as well
    /// as the ordinary claims. All checks succeed or fail together.
    Guarded(Guards),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Guards {
    /// At least one admission, creation or removal.
    Membership,
    /// Also permit replacing a generation without first removing it.
    Replace,
    /// The section may be empty, but a regular claim is mandatory.
    Optional,
}

#[derive(Clone, Copy)]
pub struct Rule {
    pub(crate) name: &'static str,
    pub marker: &'static str,
    pub minimum: u8,
    pub policy: Policy,
}

impl Rule {
    /// A stable symbol in generated device code. Never transmitted to the relay.
    pub const fn named(mut self, name: &'static str) -> Self {
        self.name = name;
        self
    }

    pub const fn new(marker: &'static str, minimum: u8, policy: Policy) -> Self {
        Self {
            name: "",
            marker,
            minimum,
            policy,
        }
    }
}

/// Static protocol registration lets the writer and fragment assembler
/// consult the exact same rules without taking another lock.
pub type Rules = &'static [Rule];

pub(crate) fn resolve(rules: Rules, body: &str, protocol: u8) -> Result<Policy, http::StatusCode> {
    let marker = body.get(..32).ok_or(http::StatusCode::BAD_REQUEST)?;
    let rule = rules
        .iter()
        .find(|r| r.marker == marker)
        .ok_or(http::StatusCode::BAD_REQUEST)?;
    if protocol < rule.minimum {
        return Err(http::StatusCode::UPGRADE_REQUIRED);
    }
    Ok(rule.policy)
}

// An ambiguous registry would let rule order decide a conflict. Reject
// it before opening the stream or serving even a read-only request.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn validate(rules: &[Rule]) -> rusqlite::Result<()> {
    let mut seen = std::collections::HashSet::new();
    if rules.is_empty()
        || rules.iter().any(|r| {
            r.marker.len() != 32
                || !crate::protocol::valid_hex(r.marker)
                || !seen.insert(r.marker)
                || !(2..=crate::log::CURRENT).contains(&r.minimum)
        })
    {
        return Err(rusqlite::Error::InvalidQuery);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use Policy::*;

    const A: Rule = Rule::new("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 2, Conditional);

    #[test]
    fn naming_a_binding_preserves_its_wire_contract() {
        let named = A.named("EDIT");
        assert_eq!(named.name, "EDIT");
        assert_eq!(named.marker, A.marker);
        assert_eq!(named.minimum, A.minimum);
        assert_eq!(named.policy, A.policy);
    }

    #[test]
    fn ambiguous_or_unusable_registries_are_rejected_before_open() {
        assert!(validate(&[]).is_err());
        assert!(validate(&[A, Rule::new(A.marker, 3, Assign)]).is_err());
        assert!(validate(&[Rule::new("bad", 2, Assign)]).is_err());
        assert!(validate(&[Rule::new(A.marker, 255, Assign)]).is_err());
    }
}
