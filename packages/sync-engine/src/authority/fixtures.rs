// Independent test protocol. Using unrelated markers here catches any
// accidental dependency on an application's private marker registry.
use crate::policy::{Guards, Policy, Rule, Rules};
pub const MAGIC: &str = "11111111111111111111111111111111";
pub const ASSIGN: &str = "22222222222222222222222222222222";
pub const DELTA: &str = "33333333333333333333333333333333";
pub const ADD: &str = "44444444444444444444444444444444";
pub const CHECK: &str = "55555555555555555555555555555555";
pub const MARKER: &str = "66666666666666666666666666666666";
pub const LAYOUT: &str = "77777777777777777777777777777777";
pub const OPTIONAL: &str = "88888888888888888888888888888888";
pub const RULES: Rules = &[
    Rule::new(MAGIC, 2, Policy::Conditional),
    Rule::new(ASSIGN, 2, Policy::Assign),
    Rule::new(DELTA, 2, Policy::RequireParents),
    Rule::new(ADD, 2, Policy::Additive),
    Rule::new(CHECK, 4, Policy::CheckOnly),
    Rule::new(MARKER, 2, Policy::Guarded(Guards::Membership)),
    Rule::new(LAYOUT, 5, Policy::Guarded(Guards::Replace)),
    Rule::new(OPTIONAL, 6, Policy::Guarded(Guards::Optional)),
];
