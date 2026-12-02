"""Orbit's review window frame surrounds Anki's template and scheduler controls."""
from pathlib import Path

from orbit_stock_face import stock_signature
from aqt import gui_hooks
from aqt.reviewer import Reviewer, ReviewerBottomBar

from review_header import ReviewHeader
from review_stage import ReviewStage


def install_review_chrome(mw, study):
    end_action = mw.form.menuTools.addAction("End Study Session")
    end_action.setVisible(False)
    end_action.triggered.connect(study.end)
    header = ReviewHeader(mw, lambda: mw.reviewer._linkHandler("edit"),
                          lambda: mw.reviewer._linkHandler("more"), end_action.trigger)
    header.hide()
    mw.mainLayout.insertWidget(1, header)
    stage = ReviewStage(mw, header)
    previous_title = None

    def show_question(card):
        nonlocal previous_title
        if previous_title is None:
            previous_title = mw.windowTitle()
        deck_name = mw.col.decks.name(card.current_deck_id())
        mw.setWindowTitle(deck_name + " — Review")
        mw.toolbarWeb.setVisible(False)
        counts = mw.reviewer._v3.counts()[1]
        end_action.setVisible(study.session is not None)
        header.update_queue(deck_name, counts,
                            bool(mw.col.conf["dueCounts"]), end_action.isVisible())
        header.show()

    def state_changed(new, old):
        nonlocal previous_title
        if old == "review" and new != "review":
            stage.reset()
            end_action.setVisible(False)
            header.hide()
            mw.toolbarWeb.setVisible(True)
            if previous_title is not None:
                mw.setWindowTitle(previous_title)
                previous_title = None

    folder = Path(__file__).parent
    grade_colors = (folder.parents[2] / "packages/ui/src/study-ratings.css").read_text()
    foundations = (folder.parents[2] / "packages/ui/src/foundations.css").read_text()
    footer_css = foundations + grade_colors + (folder / "review-footer.css").read_text()
    frame = folder.parents[2] / "packages/anki-renderer/frame"
    face_css = (frame / "study-face.css").read_text()
    face_js = (frame / "study-face.js").read_text()

    def stock_face(html, card, context):
        if context not in ("reviewQuestion", "reviewAnswer"):
            return html
        stock = stock_signature(card)
        if stock is not None:
            _, extra_field = stock
            if extra_field and context == "reviewAnswer" and extra_field in card.note().keys():
                extra = card.note()[extra_field]
                suffix = "<br>\n" + extra
                # Wrap an identifiable field boundary. Preserve any rewritten add-on or AV markup.
                if html.endswith(suffix):
                    html = html[:-len(suffix)]
                    if extra:
                        html += f'<div class="orbit-cloze-extra">{extra}</div>'
            kind = " data-cloze-card" if extra_field else ""
            return f'<div class="orbit-face" data-side="{context}"{kind}>{html}</div>'
        return html

    def style_reviewer(content, context):
        if isinstance(context, ReviewerBottomBar):
            content.head += f"<style>{footer_css}</style>"
        elif isinstance(context, Reviewer):
            content.head += f"<style>{face_css}</style>"
            content.body += f"<script type='module'>{face_js}</script>"

    gui_hooks.card_will_show.append(stock_face)
    gui_hooks.reviewer_did_show_question.append(show_question)
    gui_hooks.state_did_change.append(state_changed)
    gui_hooks.webview_will_set_content.append(style_reviewer)
