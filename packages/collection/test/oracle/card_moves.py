"""Move an explicit set of cards with Anki's undoable collection operation."""
from card_selection import selected_cards


def move_cards(col, card_ids, deck_id):
    deck = col.decks.get(deck_id, default=False)
    if not deck or deck["dyn"]:
        raise ValueError("Choose an existing regular deck.")
    return col.set_deck(list(selected_cards(col, card_ids)), deck_id)
