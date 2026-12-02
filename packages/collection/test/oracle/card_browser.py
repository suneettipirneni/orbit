from anki.collection import Collection, StripHtmlMode
from anki.sound import SoundOrVideoTag

from browser_search import PAGE_SIZE, ordered_ids, page_results
from card_content import PLAY
from collection_api import study_clock


def template_name(model, ordinal):
    return f"Cloze {ordinal + 1}" if model["type"] == 1 else model["tmpls"][ordinal]["name"]


def card_meta(col, card):
    model = card.note_type()
    queues = {-3: "Buried", -2: "Buried", -1: "Suspended", 0: "New",
              1: "Learning", 2: "Review", 3: "Learning", 4: "Preview"}
    return {"intervalDays": card.ivl, "reviews": card.reps, "lapses": card.lapses,
            "id": card.id, "flag": card.user_flag(), "deck": col.decks.name(card.did), "noteType": model["name"],
            "template": template_name(model, card.ord),
            "state": "Relearning" if card.queue >= 0 and card.type == 3 else queues.get(card.queue, "Unknown")}


def preview_card_ids(col, query, scope, sort=None, checked=None):
    ids = ordered_ids(col, query, scope, "cards", sort=sort)
    if checked is not None:
        selected = set(checked)
        return [cid for cid in ids if cid in selected]
    return list(ids)


def card_grid_source(col: Collection, query: str, scope: str, page: int, dueOrder=None, sort=None, includeAnswer=False, includeRetrievability=True, pageSize=PAGE_SIZE) -> dict:
    def describe(cid):
        card = col.get_card(cid)
        note = card.note()
        rendered = card.render_output(browser=True)
        model = card.note_type()
        template = template_name(model, card.ord)
        def line(html):
            return col._backend.html_to_text_line(text=html, preserve_media_filenames=True)
        def media(match):
            tags = rendered.question_av_tags if match[1] == "q" else rendered.answer_av_tags
            index = int(match[2])
            if index >= len(tags):
                return match[0]
            tag = tags[index]
            return "🔉" + tag.filename + "🔉" if isinstance(tag, SoundOrVideoTag) else "💬" + tag.field_text + "💬"
        retrievability = None
        if includeRetrievability:
            stats = col._backend.card_stats(cid)
            if stats.HasField("fsrs_retrievability"):
                retrievability = stats.fsrs_retrievability
        return {
            "id": cid, "template": template,
            "question": PLAY.sub(media, line(rendered.question_text))[:300] or template,
            **({"answer": PLAY.sub(media, line(rendered.answer_text.replace(rendered.question_text, "")))} if includeAnswer else {}),
            "noteFld": line(note.fields[model["sortf"]]),
            "retrievability": retrievability,
        }

    ids = ordered_ids(col, query, scope, "cards", sort=sort, dueOrder=dueOrder)
    return {**page_results(ids, page, describe, pageSize), "clock": study_clock(col), "missingDeck": col.tr.decks_no_deck()}


def note_fields(col, note):
    return {"fields": [{"name": key, "value": col._backend.strip_html(text=value, mode=StripHtmlMode.PRESERVE_MEDIA_FILENAMES)}
                       for key, value in note.items()], "tags": note.tags}

