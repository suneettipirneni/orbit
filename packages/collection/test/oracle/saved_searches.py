"""Named Anki browser expressions shared with the native Saved Searches tree."""
from browser_search import search_string


def saved_searches(col):
    saved = col.get_config("savedFilters", {})
    return [{"name": name, "query": query} for name, query in
            sorted(saved.items(), key=lambda item: (item[0].casefold(), item[0]))
            if isinstance(query, str)]


def change_saved_search(col, args):
    saved = col.get_config("savedFilters", {})
    original = args.get("original")
    if original and saved.get(original["name"]) != original["query"]:
        raise ValueError("This saved search changed. Reopen it to load the latest version.")
    if args["action"] == "delete":
        del saved[original["name"]]
    else:
        name = args["name"].strip()
        if not name:
            raise ValueError("Enter a name for this search.")
        if name in saved and (not original or name != original["name"]):
            raise ValueError("A saved search already uses this name.")
        query = search_string(col, args["query"], args["scope"]) or col.build_search_string("")
        if original and name != original["name"]:
            del saved[original["name"]]
        saved[name] = query
    return col.set_config("savedFilters", saved, undoable=True)
