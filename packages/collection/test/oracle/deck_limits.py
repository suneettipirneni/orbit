"""Edit Anki's shared, per-deck and today-only daily limits in one operation."""
from dataclasses import dataclass

from anki.collection import OpChanges
from anki.decks import UpdateDeckConfigs
from operation_tickets import OperationTickets

tickets = OperationTickets("Daily limits")
FIELDS = {"deckNew": "new", "deckReview": "review",
          "todayNew": "new_today", "todayReview": "review_today"}


@dataclass
class Draft:
    deck_id: int
    day: int
    source: dict
    applied: dict | None = None


def read(col, deck_id, day):
    deck = col._backend.get_deck(deck_id)
    if not deck.HasField("normal"):
        raise ValueError("Choose a regular deck to edit daily limits.")
    options = col.decks.get_deck_configs_for_update(deck_id)
    preset = next(entry for entry in options.all_config if entry.config.id == deck.normal.config_id)
    limits = options.current_deck.limits
    overrides = {}
    for key, field in FIELDS.items():
        active = not field.endswith("_today") or getattr(deck.normal, field.replace("_today", "_limit_today")).today == day
        overrides[key] = getattr(limits, field) if limits.HasField(field) and active else None
    return options, preset.config, {
        "path": col.decks.name(deck_id), "presetId": preset.config.id, "preset": preset.config.name,
        "presetDecks": preset.use_count,
        "presetNew": preset.config.config.new_per_day, "presetReview": preset.config.config.reviews_per_day,
        "overrides": overrides,
    }


def options(col, deck_id):
    day = col.sched.today
    _, _, source = read(col, deck_id, day)
    return {**source, "ticket": tickets.issue(col, Draft(deck_id, day, source))}


def valid_limit(value):
    return type(value) is int and 0 <= value <= 9999


def save(col, args):
    draft = tickets.get(col, args["ticket"])
    if col.sched.today != draft.day:
        raise ValueError("The study day changed. Reopen Daily limits.")
    overrides = args["overrides"]
    if (not isinstance(overrides, dict) or overrides.keys() != FIELDS.keys()
        or any(v is not None and not valid_limit(v) for v in overrides.values())):
        raise ValueError("Enter whole numbers from 0 to 9999 or leave the override blank.")
    desired = {**draft.source, "overrides": overrides}
    if "preset" in args:
        preset = args["preset"]
        if (not isinstance(preset, dict) or not preset or not preset.keys() <= {"new", "review"}
            or not all(valid_limit(v) for v in preset.values())):
            raise ValueError("Preset limits must be whole numbers from 0 to 9999.")
        desired.update(presetNew=preset.get("new", desired["presetNew"]),
                       presetReview=preset.get("review", desired["presetReview"]))

    settings, config, current = read(col, draft.deck_id, draft.day)
    # A change in preset membership matters only when writing shared limits.
    if all(desired[k] == draft.source[k] for k in ("presetNew", "presetReview")):
        current["presetDecks"] = draft.source["presetDecks"]
    if draft.applied == desired and current == desired:
        return OpChanges()
    if draft.applied is not None or current != draft.source:
        raise ValueError("The deck limits changed. Reopen Daily limits.")
    if current == desired:
        return OpChanges()
    config.config.new_per_day = desired["presetNew"]
    config.config.reviews_per_day = desired["presetReview"]
    limits = settings.current_deck.limits
    for key, field in FIELDS.items():
        value = overrides[key]
        if value == current["overrides"][key]:
            continue
        if value is None:
            limits.ClearField(field)
        else:
            setattr(limits, field, value)
        if field.endswith("_today"):
            setattr(limits, field + "_active", value is not None)
    changes = col.decks.update_deck_configs(UpdateDeckConfigs(
        target_deck_id=draft.deck_id, configs=[config], limits=limits,
        card_state_customizer=settings.card_state_customizer, fsrs=settings.fsrs,
        fsrs_health_check=settings.fsrs_health_check,
        apply_all_parent_limits=settings.apply_all_parent_limits,
        new_cards_ignore_review_limit=settings.new_cards_ignore_review_limit,
    ))
    draft.applied = desired
    return changes
