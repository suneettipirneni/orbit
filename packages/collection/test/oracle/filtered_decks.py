"""Build and maintain filtered decks with Anki's scheduler."""
import hashlib

from anki.decks import FilteredDeckConfig


def require_filtered(col, did):
    deck = col.decks.get(did, default=False)
    if not deck or not deck["dyn"]:
        raise ValueError("Select an existing filtered deck.")


def revision(deck):
    return hashlib.sha256(deck.SerializeToString(deterministic=True)).hexdigest()


def orders(col):
    enum = FilteredDeckConfig.SearchTerm.Order
    fsrs_orders = (enum.RETRIEVABILITY_ASCENDING, enum.RETRIEVABILITY_DESCENDING)
    return [{"id": i, "label": label} for i, label in enumerate(col.sched.filtered_deck_order_labels())
            if col.get_config("fsrs") or i not in fsrs_orders]


def options(col, did):
    if did:
        require_filtered(col, did)
    deck = col.sched.get_or_create_filtered_deck(did)
    config = deck.config
    available = orders(col)
    ids = {item["id"] for item in available}
    terms = [dict(search=t.search, limit=t.limit, order=t.order if t.order in ids else 1)
             for t in config.search_terms]
    second = terms[1] if len(terms) > 1 else dict(search="", limit=20, order=1)
    return {"orders": available, "second": second, "draft": {
        "deckId": did, "revision": revision(deck) if did else "", "name": deck.name,
        "terms": terms if did else terms[:1], "reschedule": config.reschedule,
        "again": config.preview_again_secs, "hard": config.preview_hard_secs,
        "good": config.preview_good_secs, "allowEmpty": deck.allow_empty}}


def build(col, args):
    did = args["deckId"]
    if did:
        require_filtered(col, did)
    deck = col.sched.get_or_create_filtered_deck(did)
    if did and revision(deck) != args["revision"]:
        raise ValueError("The filter changed in another window. Reopen it before building.")
    name = args["name"].strip()
    if not name or len(name) > 256 or any(not piece.strip() for piece in name.split("::")):
        raise ValueError("Enter a valid deck name.")
    existing = col.decks.by_name(name)
    if existing and existing["id"] != did:
        raise ValueError("A deck with that name already exists.")
    config = deck.config
    deck.name = name
    deck.allow_empty = args["allowEmpty"]
    config.reschedule = args["reschedule"]
    config.preview_again_secs, config.preview_hard_secs, config.preview_good_secs = (
        args["again"], args["hard"], args["good"])
    ids = {item["id"] for item in orders(col)}
    del config.search_terms[:]
    del config.delays[:]
    for term in args["terms"]:
        if term["order"] not in ids:
            raise ValueError("Choose an available sort order.")
        config.search_terms.add(search=term["search"], limit=term["limit"], order=term["order"])
    return col.sched.add_or_update_filtered_deck(deck)


def manage(col, did, action):
    require_filtered(col, did)
    if action == "empty":
        return col.sched.empty_filtered_deck(did)
    if action == "rebuild":
        return col.sched.rebuild_filtered_deck(did)
    raise ValueError("Unknown filtered deck action.")
