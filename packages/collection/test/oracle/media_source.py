"""Identify the live collection and its revision for read-only media inspection."""


def media_usage_context(col):
    return dict(databasePath=col.path, missingDeck=col.tr.decks_no_deck(),
                revision=col.db.scalar("select total_changes()"))
