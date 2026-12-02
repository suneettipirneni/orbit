"""Render representative live cards with installed Anki filters, and clone note types."""
from card_content import card_content
from card_info import ANSWER_BREAK
from template_layout import model_for

def catalog_sample_faces(col, card_ids):
    faces = []
    for cid in card_ids:
        card = col.get_card(cid)
        rendered = card.render_output()
        question, answer = rendered.question_text, rendered.answer_text
        if "[[type:" in question or "[[type:" in answer:
            from orbit_card import typed_preview
            question, answer = typed_preview(card, question, answer)
        answer = ANSWER_BREAK.split(answer, maxsplit=1)[-1]
        example = {}
        for side, html in (("front", question), ("back", answer)):
            text, media = card_content(col, html, rendered)
            image = next((m["name"] for m in media if m["kind"] == "image"), None)
            if image:
                example[side + "Image"] = image
            example[side] = (text or ", ".join(m["name"] for m in media if m["name"] != image))[:240]
        faces.append(example)
    return faces


def clone_type(col, args):
    name = args["name"].strip()
    if not name or any(c in name for c in "\n\r\x00\x1f"):
        raise ValueError("Enter a valid note type name.")
    if col.models.id_for_name(name) is not None:
        raise ValueError("A note type already has this name.")
    clone = col.models.copy(model_for(col, args["modelId"]), add=False)
    clone["name"] = name
    return col.models.add_dict(clone)
