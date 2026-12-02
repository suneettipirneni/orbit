"""Read card statistics and rendered sides from the active Anki collection."""
import re

from card_content import card_content
from anki.stats_pb2 import RevlogEntry

from card_browser import card_meta, note_fields

ANSWER_BREAK = re.compile(r"""<hr\b(?=[^>]*\s+id\s*=\s*(?:"answer"|'answer'|answer(?=[\s/>])))[^>]*>""", re.I)


def card_info(col, card_id):
    card = col.get_card(card_id)
    stats = col._backend.card_stats(card_id)
    rendered = card.render_output()
    answer = ANSWER_BREAK.split(rendered.answer_text, maxsplit=1)[-1]

    question, question_media = card_content(col, rendered.question_text, rendered)
    answer, answer_media = card_content(col, answer, rendered)

    def optional(field):
        return getattr(stats, field) if stats.HasField(field) else None

    return {
        **card_meta(col, card), **note_fields(col, card.note()), "noteId": card.nid,
        "question": question, "answer": answer, "questionMedia": question_media, "answerMedia": answer_media,
        "dueDate": optional("due_date"), "duePosition": optional("due_position"),
        "intervalDays": stats.interval, "reviews": stats.reviews, "lapses": stats.lapses,
        "preset": stats.preset,
        "memory": {"difficulty": stats.memory_state.difficulty, "stability": stats.memory_state.stability}
                  if stats.HasField("memory_state") else None,
        "retrievability": optional("fsrs_retrievability"),
        "log": [{"timestamp": row.time, "rating": row.button_chosen,
                 "kind": RevlogEntry.ReviewKind.Name(row.review_kind).title(),
                 "intervalSeconds": row.interval, "seconds": row.taken_secs}
                for row in stats.revlog],
    }
