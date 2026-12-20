"""Identify the bundled stock templates, including localized field names."""
from anki.stdmodels import StockNotetypeKind, get_stock_notetypes

def stock_signature(card):
    # A template-editor preview can reference a template that is not saved yet.
    if not card.id:
        return None
    col = card.col
    signatures = getattr(col, "_orbit_stock_face_signatures", None)
    if signatures is None:
        signatures = {}
        for kind, (_, getter) in enumerate(get_stock_notetypes(col)[:6]):
            model = getter(col)
            extra = model["flds"][1]["name"] if kind == StockNotetypeKind.KIND_CLOZE else None
            for template in model["tmpls"]:
                signatures[model["css"], template["qfmt"], template["afmt"]] = (kind, extra)
        col._orbit_stock_face_signatures = signatures
    template = card.template()
    return signatures.get((card.note_type()["css"], template["qfmt"], template["afmt"]))


def study_presentation(card, side, html):
    signature = stock_signature(card)
    if signature is None:
        return None
    _, extra_field = signature
    presentation = {"kind": "cloze" if extra_field else "basic"}
    if extra_field and side == "answer" and extra_field in card.note().keys():
        extra = card.note()[extra_field]
        if extra and html.endswith("<br>\n" + extra):
            # Offsets in the renderer count UTF-16 code units.
            presentation["extraLength"] = len(extra.encode("utf-16-le")) // 2
    return presentation
