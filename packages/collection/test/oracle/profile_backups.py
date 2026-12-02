"""Read and update backup metadata held in the open Anki collection."""


def counts(col):
    decks, notes, cards, reviews = col.db.first(
        "select (select count(*) from decks), (select count(*) from notes), "
        "(select count(*) from cards), (select count(*) from revlog where ease>0)")
    return dict(decks=decks, notes=notes, cards=cards, reviews=reviews)


BACKUP_FIELDS = {"daily": "daily", "weekly": "weekly", "monthly": "monthly",
                 "minimumMinutes": "minimum_interval_mins"}


def save_backup_settings(col, previous, settings):
    prefs = col.get_preferences()
    for key, attribute in BACKUP_FIELDS.items():
        value = settings[key]
        minimum = 5 if key == "minimumMinutes" else 0
        if type(value) is not int or not minimum <= value <= 9999:
            raise ValueError("Invalid backup setting.")
        if value == previous[key]:
            continue
        current = getattr(prefs.backups, attribute)
        if current != previous[key] and current != value:
            raise ValueError("Backup settings changed. Reopen the dialog to load the current values.")
        setattr(prefs.backups, attribute, value)
    return col.set_preferences(prefs)


def backup_summary(col):
    limits = col.get_preferences().backups
    return {"current": counts(col), "retention": {
        key: getattr(limits, attribute) for key, attribute in BACKUP_FIELDS.items()}}
