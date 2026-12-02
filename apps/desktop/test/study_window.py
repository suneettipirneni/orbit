"""Switch the independent review window to Orbit's trusted completion view."""
from aqt import gui_hooks
from aqt.operations import CollectionOp, QueryOp

from review_session import ReviewSession


class StudyWindow:
    def __init__(self, mw, browse, presentation):
        self.browse = browse
        self.mw = mw
        self.presentation = presentation
        self.session = None
        self.showing_summary = False
        self.undo_pending = False
        self.resume_requested = False
        gui_hooks.reviewer_will_answer_card.append(self.before_rating)
        gui_hooks.reviewer_did_answer_card.append(self.record)
        gui_hooks.overview_did_refresh.append(self.overview_ready)
        gui_hooks.state_will_change.append(self.leave_summary)
        gui_hooks.state_did_change.append(self.review_ended)
        gui_hooks.profile_will_close.append(self.clear)

    def start(self, deck_id):
        if self.undo_pending:
            raise ValueError("Wait for the last rating to be undone.")
        if self.session and self.session.deck_id == deck_id:
            if self.mw.state == "review":
                return
            if self.mw.state == "overview" and self.session.ended_early:
                if self.showing_summary:
                    self.resume(self.session)
                else:
                    self.resume_requested = True
                return
        if self.mw.state == "review" and self.mw.reviewer.state == "transition":
            raise ValueError("Wait for the current rating to finish before switching decks.")
        self.clear()
        self.session = ReviewSession(deck_id)
        self.enter_review(deck_id)

    def enter_review(self, deck_id):
        if self.mw.state not in ("deckBrowser", "overview"):
            self.show_reviewer(deck_id)
            return

        session, col, state = self.session, self.mw.col, self.mw.state

        def current():
            return self.session is session and self.mw.col is col and self.mw.state == state

        def page_ready(ready):
            if ready and current():
                self.show_reviewer(deck_id)

        def deck_ready(deck):
            if not current():
                return
            if deck is None:
                self.clear()
                return
            # A previous deck-list query can still write to the shared webview.
            # Wait for its render and DOM-ready bridge before navigating again.
            self.mw.web.evalWithCallback("true", page_ready)

        QueryOp(parent=self.mw, op=lambda col: col.decks.get(deck_id, default=False),
                success=deck_ready).run_in_background()

    def show_reviewer(self, deck_id):
        # Selecting even the current deck can insert a collection undo step.
        if self.mw.col.decks.selected() != deck_id:
            self.mw.col.decks.select(deck_id)
        self.mw.col.startTimebox()
        self.mw.moveToState("review")

    def end(self):
        if not self.session or self.mw.state != "review":
            return
        # The answer operation owns the current card while a rating is being committed.
        if self.mw.reviewer.state not in ("question", "answer"):
            return
        self.session.ended_early = True
        self.mw.moveToState("overview")

    def before_rating(self, decision, reviewer, card):
        if self.session and decision[0]:
            self.session.mark_log_position(reviewer.mw.col)
        return decision

    def record(self, reviewer, card, ease):
        if self.session and card and self.mw.state == "review":
            self.session.record_rating(reviewer, card, ease)

    def review_ended(self, new, old):
        if old != "review" or new == "review" or not self.session:
            return
        if new != "overview" or (not self.session.ended_early and self.mw.reviewer._v3 is not None):
            self.clear()
            return
        self.session.finish()
        if not self.session.ended_early and not any(self.session.summary(self.mw.col)["ratings"]):
            self.clear()

    def overview_ready(self, overview):
        session = self.session
        if session and self.mw.state == "overview" and not self.showing_summary and (session.steps or session.ended_early):
            # Anki navigates the underlying webview asynchronously. Wait for its
            # DOM-ready bridge before offering an undo that navigates it back.
            overview.web.evalWithCallback("true", lambda ready: self.show_summary(session) if ready else None)

    def show_summary(self, session):
        if self.session is not session or self.showing_summary or self.mw.state != "overview":
            return
        if self.resume_requested:
            self.resume(session)
            return
        self.mw.clearStateShortcuts()
        self.showing_summary = True
        title = "Session ended" if session.ended_early else "Session complete"
        self.presentation.open(session.token, self.mw.col.decks.name(session.deck_id) + " — " + title)

    def leave_summary(self, new, old):
        if self.showing_summary or (old == "overview" and self.session and new != "review"):
            self.clear()

    def clear(self):
        self.resume_requested = False
        if self.showing_summary:
            self.showing_summary = False
            self.presentation.close()
        self.session = None

    def window_closed(self):
        # The summary already sits over an idle overview. Loading a hidden deck
        # browser here can overwrite the reviewer if Study deck reopens it immediately.
        idle_overview = self.showing_summary and self.mw.state == "overview"
        self.clear()
        if not idle_overview:
            self.mw.moveToState("deckBrowser")

    def summary(self):
        if not self.session or not self.showing_summary:
            raise ValueError("This study session has ended.")
        return self.session.summary(self.mw.col)

    def resume(self, session):
        if not self.mw.col.decks.get(session.deck_id, default=False):
            raise ValueError("This deck no longer exists.")
        self.clear()
        self.session = session
        session.resume()
        # The summary is offered only after the overview's DOM is ready.
        # Return to review before undo's operation hooks run, so they update
        # the restored card instead of starting another overview render.
        self.show_reviewer(session.deck_id)
        self.mw.show()
        self.mw.raise_()
        self.mw.activateWindow()

    def act(self, args, reply):
        session = self.session
        if not self.showing_summary or not session or session.token != args["id"] or self.undo_pending:
            raise ValueError("This session has changed.")
        if args["action"] == "browse":
            self.browse(session.card_query(self.mw.col, args.get("rating")))
            reply()
            return
        if args["action"] == "close":
            reply()
            self.mw.close()
            return

        if args["action"] == "resume":
            if not session.ended_early:
                raise ValueError("This review queue is complete.")
            self.resume(session)
            reply()
            return

        def undo_rating(col):
            if self.session is not session or session.last_undoable(col) is None:
                raise ValueError("Another collection change now comes after this rating.")
            return col.undo()

        def resumed(result):
            self.undo_pending = False
            gui_hooks.state_did_undo(result)
            if self.session is session and self.showing_summary:
                self.resume(session)
            reply()

        def failed(error):
            self.undo_pending = False
            reply(error=error)

        self.undo_pending = True
        CollectionOp(self.mw, undo_rating).success(resumed).failure(failed).run_in_background(initiator=self.mw.reviewer)
