from collection_api import study_clock
from note_grid_faces import note_faces
from browser_search import ordered_ids, page_results


def note_title(col, note, model):
    title = col._backend.html_to_text_line(text=note.fields[model["sortf"]], preserve_media_filenames=True)
    return title[:300] or "Empty sort field"


def browse_notes(col, query, scope, page, sort=None):
    return note_page(col, query, scope, page, sort)


def note_grid_source(col, query, scope, page, sort=None, includeFaces=False, includeRetrievability=False):
    result = note_page(col, query, scope, page, sort, includeFaces, includeRetrievability)
    return {**result, **study_clock(col)}


def note_page(col, query, scope, page, sort, faces=False, retrievability=False):
    def describe(nid):
        note = col.get_note(nid)
        model = note.note_type()
        siblings = note.card_ids()
        row = {"id": nid, "title": note_title(col, note, model), "noteType": model["name"],
                "cardCount": len(siblings), "tags": note.tags}
        if siblings and (faces or retrievability):
            first = min(siblings)
            if faces:
                row.update(note_faces(col, first))
            if retrievability:
                stats = col._backend.card_stats(first)
                row["retrievability"] = stats.fsrs_retrievability if stats.HasField("fsrs_retrievability") else None
        return row

    ids = ordered_ids(col, query, scope, "notes", sort=sort)
    return page_results(ids, page, describe)

