"""Record expected bulk edit scopes from the pinned Anki collection APIs."""
from collections import Counter
import json
import sys
from anki.collection import Collection

col = Collection(sys.argv[1])
try:
    source = col.decks.id("Fieldwork::Leaves")
    col.decks.id("Fieldwork archive")
    col.decks.id("Straße::語彙")
    destination = col.decks.id("Archive")
    model = col.models.by_name("Basic (and reversed card)")
    selected = []
    for title, tags in [
        ("First specimen", ["plant", "plant::fern", "𐕰Z", "𐖗A"]),
        ("Second specimen", ["plant::fern", "ΐ", "ά"]),
        ("Unselected specimen", ["other"]),
    ]:
        note = col.new_note(model)
        note.fields = [title, "Back"]
        note.tags = tags
        col.add_note(note, source)
        selected.append(note)
    first, second, _ = selected
    picked = [*first.card_ids(), second.card_ids()[0]]
    deck = col.sched.get_or_create_filtered_deck(0)
    deck.name = "Temporary practice"
    deck.config.search_terms[0].search = f"cid:{picked[0]}"
    filtered = col.sched.add_or_update_filtered_deck(deck).id
    assert col.get_card(picked[0]).did == filtered
    tags = Counter(t for n in (first, second) for t in col.get_note(n.id).tags)
    counts = Counter(col.get_card(cid).did for cid in col.find_cards(""))
    print(json.dumps({
        "source": source, "destination": destination, "filtered": filtered,
        "cardIds": picked + picked, "noteIds": [second.id, first.id, second.id],
        "selection": {
            "noteIds": [first.id, second.id],
            "cardIds": [card.id for note in (first, second) for card in note.cards()],
            "firstCardIds": [note.cards()[0].id for note in (first, second)],
        },
        "summary": {
            "notes": 2, "cards": len(first.card_ids()) + len(second.card_ids()),
            "tags": [{"name": t, "notes": tags[t]} for t in sorted(tags, key=str.casefold)]
        },
        "destinations": [{"id": d.id, "path": d.name, "count": counts[d.id]}
                         for d in col.decks.all_names_and_ids(include_filtered=False)],
    }))
finally:
    col.close()
