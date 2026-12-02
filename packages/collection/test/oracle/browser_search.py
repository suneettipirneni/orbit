"""Shared query grouping and page boundaries for Anki card and note searches."""
PAGE_SIZE = 50


def search_string(col, query, scope):
    scopes = {"all": "", "due": "is:due", "new": "is:new", "buried": "is:buried", "suspended": "is:suspended",
              "marked": "tag:re:^marked$"}
    terms = [term for term in (query.strip(), scopes[scope]) if term]
    return col.build_search_string(*terms) if terms else ""


def ordered_ids(col, query, scope, mode, sort=None, dueOrder=None):
    find = col.find_notes if mode == "notes" else col.find_cards
    default = "n.id desc" if mode == "notes" else "c.id desc"
    order = col.get_browser_column("cardDue") if dueOrder else default
    if sort:
        order = browser_column(col, sort["column"])
    reverse = (sort["direction"] if sort else dueOrder) == "desc"
    return find(search_string(col, query, scope), order=order, reverse=reverse)


def match_ids(col, query, scope, mode, order=None):
    if order is not None:
        return list(ordered_ids(col, query, scope, mode, sort=order.get("sort")))
    search = search_string(col, query, scope)
    return list(col.find_notes(search) if mode == "notes" else col.find_cards(search))


def page_results(ids, page, describe, page_size=PAGE_SIZE):
    page = min(page, max(0, (len(ids) - 1) // page_size))
    start = page * page_size
    return {"rows": [describe(id_) for id_ in ids[start:start + page_size]], "total": len(ids),
            "page": page, "pageSize": page_size}


def browser_column(col, key):
    columns = {"due": "cardDue", "deck": "deck", "noteType": "note", "template": "template",
               "intervalDays": "cardIvl", "reviews": "cardReps", "lapses": "cardLapses", "tags":"noteTags"}
    return col.get_browser_column(columns.get(key, key))
