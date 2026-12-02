"""Line-delimited RPC. Prefix responses so upstream diagnostic output stays separate."""
import json
import sys
from pathlib import Path
from uuid import uuid4

from anki.collection import Collection
from media_source import media_usage_context
from collection_snapshot import allow_snapshot_readers
from type_catalog import catalog_sample_faces, clone_type
from field_schema import save_fields
from template_layout import preview_layout, save_layout
from editor_fields import previous_notes, set_field_pin
from note_creation import create_note, create_next_note
from note_editor import save_note
from note_browser import browse_notes, note_grid_source
from batch_tags import change_tags, set_marked, tickets as tag_tickets
import card_schedule
import note_type_change
import note_deletion
import note_replace
import deck_limits
import deck_deletion
import deck_organization
import custom_study
from card_actions import change_cards
from filtered_decks import build, manage, options
from saved_searches import change_saved_search
from browser_search import match_ids
from card_moves import move_cards
from card_info import card_info
from card_browser import preview_card_ids, card_grid_source
from collection_api import create_deck, library, pin_deck, study_clock


def respond(request, dispatch):
    try:
        value = dispatch(request["command"], request["input"])
        result = {"id": request["id"], "value": value}
    except Exception as error:
        result = {"id": request["id"], "error": str(error)}
    print("ORBIT_RPC " + json.dumps(result), flush=True)


def serve(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    col = Collection(str(path.resolve()))
    allow_snapshot_readers(col)

    collection_id = uuid4().hex

    def dispatch(command, args):
        if command == "collectionReadContext":
            context = dict(databasePath=col.path, collectionId=collection_id)
            if args.get("includeStudyTiming"):
                timing = col.sched._timing_today()
                context["studyTiming"] = dict(today=timing.days_elapsed, cutoff=timing.next_day_at)
            if args.get("includeClock"):
                context["clock"] = study_clock(col)
            if args.get("includeDeckLabel"):
                context["missingDeck"] = col.tr.decks_no_deck()
            if args.get("includePreviousNotes"):
                context["previousNotes"] = previous_notes(col)
            if args.get("includeRevision"):
                context["revision"] = col.db.scalar("select total_changes()")
            return context
        if command == "noteMediaContext":
            return dict(directory=col.media.dir(), collectionId=collection_id, profile="Web workspace")
        if command == "mediaUsageContext":
            if args["profile"] != "Web workspace" or args["collectionId"] != collection_id:
                raise ValueError("The open collection changed.")
            return media_usage_context(col)
        if command == "filteredOptions":
            return options(col, args["deckId"])
        if command == "buildFilter":
            return {"id": build(col, args).id}
        if command == "manageFilter":
            manage(col, args["deckId"], args["action"])
            return None
        if command == "library":
            return {**library(col, "Web workspace"), "sidebarCollapsed": col.get_config("orbitSidebarCollapsed", False)}
        if command == "customStudyOptions":
            return custom_study.options(col, args["deckId"])
        if command == "applyCustomStudy":
            return custom_study.apply(col, args).value
        if command == "undoCustomStudy":
            custom_study.tickets.undo(col, args["ticket"])
            return None
        if command == "deckLimits":
            return deck_limits.options(col, args["deckId"])
        if command == "saveDeckLimits":
            deck_limits.save(col, args)
            return None
        if command == "previewDeleteDeck":
            return deck_deletion.preview(col, args["deckId"])
        if command == "deleteDeck":
            return {"canUndo": deck_deletion.remove(col, args["ticket"]).can_undo}
        if command == "undoDeleteDeck":
            deck_deletion.tickets.undo(col, args["ticket"])
            return None
        if command == "organizeDeckOptions":
            return deck_organization.options(col,args["deckId"])
        if command == "organizeDeck":
            result = deck_organization.organize(col,args)
            return {"path": result.path, "canUndo": result.can_undo}
        if command == "undoOrganizeDeck":
            deck_organization.tickets.undo(col,args["ticket"])
            return None
        if command == "changeSavedSearch":
            change_saved_search(col, args)
            return None
        if command == "setNotesMarked":
            return set_marked(col, args).response()
        if command == "changeTags":
            return change_tags(col, args).response()
        if command == "undoTags":
            tag_tickets.undo(col, args["ticket"])
            return None
        if command == "replaceScope":
            return note_replace.options(col,args)
        if command == "replaceNotes":
            return note_replace.apply(col,args).value
        if command == "undoReplaceNotes":
            note_replace.tickets.undo(col,args["ticket"])
            return None
        if command == "noteTypeChangeScope":
            return note_type_change.scope(col, args)
        if command == "noteTypeMapping":
            return note_type_change.mapping(col, args)
        if command == "convertNoteType":
            return {"canUndo": note_type_change.apply(col, args).can_undo}
        if command == "undoTypeConversion":
            note_type_change.plans.undo(col, args["ticket"])
            return None
        if command == "previewDeleteNotes":
            return note_deletion.preview(col,args["mode"],args["ids"])
        if command == "deleteNotes":
            return {"canUndo":note_deletion.remove(col,args["ticket"]).can_undo}
        if command == "undoDeleteNotes":
            note_deletion.tickets.undo(col,args["ticket"])
            return None
        if command == "scheduleScope":
            return card_schedule.scope(col, args["cardIds"])
        if command == "scheduleCards":
            result = card_schedule.apply_schedule(col, args["ticket"], args["change"])
            return {"count": result.count, "canUndo": result.can_undo}
        if command == "undoSchedule":
            card_schedule.undo_schedule(col, args["ticket"])
            return None
        if command == "changeCards":
            return {"changed": change_cards(col, args).count}
        if command == "moveCards":
            return {"moved": move_cards(col, args["cardIds"], args["deckId"]).count}
        if command == "pinDeck":
            pin_deck(col, args["deckId"], args["pinned"])
            return None
        if command == "setSidebar":
            col.set_config("orbitSidebarCollapsed", args["collapsed"])
            return None
        if command == "catalogSampleFaces":
            return catalog_sample_faces(col,args["cardIds"])
        if command == "cloneType":
            return {"id": clone_type(col, args).id}
        if command == "saveFields":
            save_fields(col,args)
            return None
        if command == "previewLayout":
            return preview_layout(col,args)
        if command == "saveLayout":
            save_layout(col,args)
            return None
        if command == "createNextNote":
            return create_next_note(col, args).value
        if command == "setFieldPin":
            set_field_pin(col, args["modelId"], args["name"], args["pinned"])
            return None
        if command == "createNote":
            create_note(col, args)
            return None
        if command == "saveNote":
            save_note(col, args["noteId"], args["revision"], args["fields"], args["tags"])
            return None
        if command == "browserMatchIds":
            return match_ids(col, **args)
        if command == "noteGridSource":
            return note_grid_source(col, **args)
        if command == "browseNotes":
            return browse_notes(col, **args)
        if command == "previewCardIds":
            return preview_card_ids(col, **args)
        if command == "cardGridSource":
            return card_grid_source(col, **args)
        if command == "cardInfo":
            return card_info(col, args["cardId"])
        if command == "createDeck":
            return {"id": create_deck(col, args["name"]).id}
        raise ValueError("This action requires the desktop app.")

    try:
        for line in sys.stdin:
            respond(json.loads(line), dispatch)
    finally:
        col.close()


if __name__ == "__main__":
    serve(Path(sys.argv[1]))
