use super::rows::Change;
use anki_proto::decks::deck::Common;
use prost::Message;
use serde_json::Value;

// None means retain the entire operation as a conflict. In particular, never
// install the revlog or deck counts of a rejected schedule transition.
pub fn merge(change: &Change, current: &Value) -> Option<Value> {
    let base = &change.before;
    let next = &change.after;
    if current == base {
        return Some(next.clone());
    }
    if next.is_null()
        || current == next && !matches!(change.table.as_str(), "revlog" | "decks" | "cards")
    {
        return Some(next.clone());
    }
    if !base.is_array() || !current.is_array() {
        return None;
    }
    let mut result = current.clone();
    let ignore: &[usize] = match change.table.as_str() {
        "notes" => {
            let old = base[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            let new = next[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            let mut fields = current[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            if old.len() != new.len()
                || new.len() != fields.len()
                || current[2] != base[2]
                || next[2] != base[2]
            {
                return None;
            }
            for i in 0..old.len() {
                if new[i] != old[i] {
                    if fields[i] != old[i] && fields[i] != new[i] {
                        return None;
                    }
                    fields[i] = new[i];
                }
            }
            result[6] = fields.join("\u{1f}").into();
            &[3, 4, 6]
        }
        "decks" => {
            if next[4] != base[4] {
                let decode =
                    |v: &Value| Common::decode(hex::decode(v.as_str()?).ok()?.as_slice()).ok();
                let prior = decode(&base[4])?;
                let incoming = decode(&next[4])?;
                let mut accepted = decode(&current[4])?;
                if incoming.last_day_studied < accepted.last_day_studied {
                    return None;
                }
                if incoming.last_day_studied > accepted.last_day_studied {
                    accepted = incoming;
                } else {
                    let sum = |a: i32, b: i32, c: i32| {
                        a.checked_add(b.checked_sub(
                            if prior.last_day_studied == incoming.last_day_studied {
                                c
                            } else {
                                0
                            },
                        )?)
                    };
                    accepted.new_studied = sum(
                        accepted.new_studied,
                        incoming.new_studied,
                        prior.new_studied,
                    )?;
                    accepted.review_studied = sum(
                        accepted.review_studied,
                        incoming.review_studied,
                        prior.review_studied,
                    )?;
                    accepted.milliseconds_studied = sum(
                        accepted.milliseconds_studied,
                        incoming.milliseconds_studied,
                        prior.milliseconds_studied,
                    )?;
                }
                result[4] = hex::encode_upper(accepted.encode_to_vec()).into();
            }
            &[2, 3, 4]
        }
        "cards" => {
            // A scheduling transition is indivisible, even when two answers
            // would happen to produce the same interval.
            let changed = |v: &Value| (6..=15).chain([17]).any(|i| v[i] != base[i]);
            if changed(current) && changed(next) {
                return None;
            }
            &[4, 5]
        }
        _ => return None,
    };
    let stamp = if change.table == "cards" {
        4
    } else if change.table == "notes" {
        3
    } else {
        2
    };
    for i in 0..base.as_array()?.len() {
        if ignore.contains(&i) || next[i] == base[i] {
            continue;
        }
        if current[i] != base[i] && current[i] != next[i] {
            return None;
        }
        result[i] = next[i].clone();
    }
    result[stamp] = next[stamp].clone();
    result[stamp + 1] = next[stamp + 1].clone();
    Some(result)
}
