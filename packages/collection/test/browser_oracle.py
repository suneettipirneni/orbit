"""Reference card rows built with Anki card statistics and its card and note objects."""
from anki.collection import Collection
from anki.sound import SoundOrVideoTag
from card_browser import card_meta
from browser_search import ordered_ids, page_results
from card_content import PLAY


def due_fields(stats):
    return {"dueDate": stats.due_date if stats.HasField("due_date") else None,
            "duePosition": stats.due_position if stats.HasField("due_position") else None}


def browse_cards(col: Collection, query: str, scope: str, page: int, dueOrder=None, sort=None, includeAnswer=False) -> dict:
    def describe(cid):
        card = col.get_card(cid)
        note = card.note()
        rendered = card.render_output(browser=True)
        stats = col._backend.card_stats(cid)
        def line(html):
            return col._backend.html_to_text_line(text=html, preserve_media_filenames=True)
        def media(match):
            tags = rendered.question_av_tags if match[1] == "q" else rendered.answer_av_tags
            index = int(match[2])
            if index >= len(tags):
                return match[0]
            tag = tags[index]
            return "🔉" + tag.filename + "🔉" if isinstance(tag, SoundOrVideoTag) else "💬" + tag.field_text + "💬"
        row = card_meta(col, card)
        return {
            **row, **due_fields(stats), "noteId": card.nid, "tags": note.tags,
            "question": PLAY.sub(media, line(rendered.question_text))[:300] or row["template"],
            **({"answer": PLAY.sub(media, line(rendered.answer_text.replace(rendered.question_text, "")))} if includeAnswer else {}),
            "noteFld": line(note.fields[card.note_type()["sortf"]]),
            "retrievability": stats.fsrs_retrievability if stats.HasField("fsrs_retrievability") else None,
        }

    ids = ordered_ids(col, query, scope, "cards", sort=sort, dueOrder=dueOrder)
    return page_results(ids, page, describe)
