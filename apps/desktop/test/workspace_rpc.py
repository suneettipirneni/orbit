import json

from open_package import open_package
from scheduler_bridge import dispatch_scheduler
from media_commands import dispatch_media
from type_catalog import catalog_sample_faces, clone_type
from field_schema import save_fields
from template_layout import preview_layout, save_layout
from sync_commands import dispatch_sync
from maintenance_commands import dispatch_check
from backup_commands import dispatch_backup
import aqt
from aqt.deckoptions import display_options_for_deck_id
from aqt.operations import CollectionOp, QueryOp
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


def dispatch(req, show_preview, study, sync, imports, prompts, history=None):
    def reply(value=None, error=None):
        message = {"id": req["id"], "value": value}
        if error:
            message["error"] = str(error)
        print("ORBIT_RPC " + json.dumps(message), flush=True)

    try:
        mw = aqt.mw
        if req["command"] == "resumeImportedCollection":
            from transfer_bridge import resume_collection
            resume_collection(mw, req["input"]["profile"], req["input"].get("restoredBackup", False))
            reply()
            return
        if not mw.col or not mw.pm.name:
            raise ValueError("Open a profile to use the collection.")
        command, args = req["command"], req["input"]
        if sync.transfers.closing and command not in ("answerWorkspacePrompt", "workspacePrompt", "syncActivity"):
            raise ValueError("The profile is closing.")
        answering_transfer = (command == "answerWorkspacePrompt" and sync.transfers.active
                              and args["ticket"] == sync.transfers.active.ticket)
        if sync.transfers.active and not answering_transfer and command not in ("workspacePrompt", "syncActivity"):
            raise ValueError("Wait for the collection sync to finish.")
        if dispatch_scheduler(mw, command, args, reply):
            return
        if command == "workspacePrompt":
            reply(prompts.current())
        elif command == "answerWorkspacePrompt":
            prompts.answer(args["ticket"], args["accepted"], args.get("options"), args.get("direction"))
            reply()
        elif command == "applyCollectionHistory" and history:
            history.apply(args, reply)
        elif command == "commitPreparedFile":
            from prepared_import import prepared_import
            prepared_import(mw, args, reply, imports)
        elif command in ("transferContext", "chooseExportPath", "releaseCollectionForImport", "confirmTransfer", "rememberTransferDirectory",
                         "importPreparedFile"):
            from transfer_bridge import transfer_command
            transfer_command(mw, command, args, reply, prompts, imports)
        elif command == "openPackageFile":
            imports.identity(mw.col)
            open_package(mw, args["path"], reply, prompts, imports)
        elif command in ("chooseTransferImport", "verifyImportCollection", "applyMappedNotes", "importRows"):
            imports.dispatch(mw, command, args, reply, prompts)
        elif command in ("chooseMediaFile", "mediaUsageContext"):
            dispatch_media(mw, command, args, reply, imports)
        elif command == "stopMediaSync":
            sync.stop_media(mw, args["ticket"])
            reply()
        elif command == "signInToSync":
            sync.sign_in.start(mw, args, reply)
        elif command == "cancelSyncSignIn":
            reply(sync.sign_in.cancel(mw, args["ticket"]))
        elif command == "registerAnkiWeb":
            from aqt.qt import QDesktopServices, QUrl
            if not QDesktopServices.openUrl(QUrl("https://ankiweb.net/account/register")):
                raise ValueError("Could not open AnkiWeb registration in your browser.")
            reply()
        elif command in ("checkSyncStatus", "syncOverview", "syncActivity", "saveSyncSettings", "disconnectSyncAccount"):
            dispatch_sync(mw, sync, command, args, reply)
        elif command in ("repairDatabase","mediaCheck","trashUnused","restoreMediaTrash","emptyCardCheck","deleteEmptyCards", "undoEmptyCardCleanup"):
            dispatch_check(mw,command,args,reply)
        elif command == "backupLocation":
            reply(dict(folder=mw.pm.backupFolder(), profile=mw.pm.name, collectionId=imports.identity(mw.col)))
        elif command in ("backupSummary", "createBackup", "saveBackupSettings"):
            if command == "backupSummary":
                imports.require_current(mw, args)
            dispatch_backup(mw, command, args, reply)
        elif command == "library":
            profile = mw.pm.name
            collapsed = mw.pm.profile.get("orbitSidebarCollapsed", False)
            QueryOp(parent=mw, op=lambda col: {**library(col, profile), "sidebarCollapsed": collapsed}, success=reply).failure(
                lambda e: reply(error=e)).run_in_background()
        elif command == "buildFilter":
            CollectionOp(mw, lambda col: build(col, args)).success(
                lambda result: reply({"id": result.id})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "manageFilter":
            CollectionOp(mw, lambda col: manage(col, args["deckId"], args["action"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "collectionReadContext":
            context = dict(databasePath=mw.col.path, collectionId=imports.identity(mw.col))
            if args.get("includeStudyTiming"):
                timing = mw.col.sched._timing_today()
                context["studyTiming"] = dict(today=timing.days_elapsed, cutoff=timing.next_day_at)
            if args.get("includeClock"):
                context["clock"] = study_clock(mw.col)
            if args.get("includeDeckLabel"):
                context["missingDeck"] = mw.col.tr.decks_no_deck()
            if args.get("includePreviousNotes"):
                context["previousNotes"] = previous_notes(mw.col)
            if args.get("includeRevision"):
                context["revision"] = mw.col.db.scalar("select total_changes()")
            reply(context)
        elif command == "noteMediaContext":
            reply(dict(directory=mw.col.media.dir(), collectionId=imports.identity(mw.col), profile=mw.pm.name))
        elif command in ("filteredOptions", "browserMatchIds", "previewCardIds", "cardGridSource", "browseNotes", "noteGridSource", "cardInfo"):
            def read_cards(col):
                if command == "filteredOptions":
                    return options(col, args["deckId"])
                if command == "previewCardIds":
                    return preview_card_ids(col, **args)
                if command == "browserMatchIds":
                    return match_ids(col, **args)
                if command == "noteGridSource":
                    return note_grid_source(col, **args)
                if command == "browseNotes":
                    return browse_notes(col, **args)
                if command == "cardInfo":
                    return card_info(col, args["cardId"])
                return card_grid_source(col, **args)
            QueryOp(parent=mw, op=read_cards, success=reply).failure(
                lambda e: reply(error=e)).run_in_background()
        elif command == "changeSavedSearch":
            CollectionOp(mw, lambda col: change_saved_search(col, args)).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command in ("changeTags", "setNotesMarked"):
            change = set_marked if command == "setNotesMarked" else change_tags
            CollectionOp(mw, lambda col: change(col, args)).success(
                lambda result: reply(result.response())).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoTags":
            CollectionOp(mw, lambda col: tag_tickets.undo(col, args["ticket"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "replaceScope":
            QueryOp(parent=mw, op=lambda col: note_replace.options(col,args),success=reply).failure(
                lambda e: reply(error=e)).run_in_background()
        elif command == "replaceNotes":
            CollectionOp(mw, lambda col: note_replace.apply(col,args)).success(
                lambda result:reply(result.value)).failure(lambda e:reply(error=e)).run_in_background()
        elif command == "undoReplaceNotes":
            CollectionOp(mw,lambda col:note_replace.tickets.undo(col,args["ticket"])).success(
                lambda _:reply()).failure(lambda e:reply(error=e)).run_in_background()
        elif command in ("noteTypeChangeScope", "noteTypeMapping"):
            read = note_type_change.scope if command == "noteTypeChangeScope" else note_type_change.mapping
            QueryOp(parent=mw, op=lambda col: read(col, args), success=reply).failure(
                lambda e: reply(error=e)).run_in_background()
        elif command == "convertNoteType":
            CollectionOp(mw, lambda col: note_type_change.apply(col, args)).success(
                lambda result: reply({"canUndo": result.can_undo})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoTypeConversion":
            CollectionOp(mw, lambda col: note_type_change.plans.undo(col, args["ticket"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "previewDeleteNotes":
            QueryOp(parent=mw, op=lambda col: note_deletion.preview(col,args["mode"],args["ids"]), success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "deleteNotes":
            CollectionOp(mw,lambda col: note_deletion.remove(col,args["ticket"])).success(lambda result: reply({"canUndo":result.can_undo})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoDeleteNotes":
            CollectionOp(mw,lambda col: note_deletion.tickets.undo(col,args["ticket"])).success(lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "scheduleScope":
            QueryOp(parent=mw, op=lambda col: card_schedule.scope(col, args["cardIds"]),
                    success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "scheduleCards":
            CollectionOp(mw, lambda col: card_schedule.apply_schedule(col, args["ticket"], args["change"])).success(
                lambda result: reply({"count": result.count, "canUndo": result.can_undo})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoSchedule":
            CollectionOp(mw, lambda col: card_schedule.undo_schedule(col, args["ticket"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "changeCards":
            CollectionOp(mw, lambda col: change_cards(col, args)).success(
                lambda result: reply({"changed": result.count})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "moveCards":
            CollectionOp(mw, lambda col: move_cards(col, args["cardIds"], args["deckId"])).success(
                lambda result: reply({"moved": result.count})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "catalogSampleFaces":
            QueryOp(parent=mw, op=lambda col: catalog_sample_faces(col,args["cardIds"]), success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "cloneType":
            CollectionOp(mw, lambda col: clone_type(col,args)).success(
                lambda result: reply({"id":result.id})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "saveFields":
            CollectionOp(mw, lambda col: save_fields(col,args)).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "previewLayout":
            QueryOp(parent=mw, op=lambda col: preview_layout(col, args),
                    success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "saveLayout":
            CollectionOp(mw, lambda col: save_layout(col, args)).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "createNextNote":
            CollectionOp(mw, lambda col: create_next_note(col, args)).success(
                lambda result: reply(result.value)).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "setFieldPin":
            CollectionOp(mw, lambda col: set_field_pin(col, args["modelId"], args["name"], args["pinned"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "createNote":
            CollectionOp(mw, lambda col: create_note(col, args)).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "saveNote":
            CollectionOp(mw, lambda col: save_note(col, args["noteId"], args["revision"], args["fields"], args["tags"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "reviewSummary":
            reply(study.summary())
        elif command == "reviewCardInfo":
            reviewer = mw.reviewer
            card = reviewer.previous_card if args["position"] == "previous" else reviewer.card
            if not study.session or card is None:
                reply()
            else:
                card_id = card.id
                QueryOp(parent=mw, op=lambda col: card_info(col, card_id), success=reply).failure(
                    lambda error: reply(error=error)).run_in_background()
        elif command in ("endStudySession", "editReviewNote"):
            if not study.session or args["id"] != study.session.token or mw.state != "review":
                raise ValueError("This study session has changed.")
            if mw.reviewer.state not in ("question", "answer"):
                raise ValueError("Wait for the current card to finish loading.")
            if command == "endStudySession":
                study.end()
            else:
                mw.onEditCurrent()
            reply()
        elif command == "returnToReview":
            reviewer = mw.reviewer
            if (study.session and study.session.token == args["sessionId"] and mw.state == "review"
                    and reviewer.state in ("question", "answer") and reviewer.card
                    and reviewer.card.id == args["cardId"]):
                mw.show()
                mw.raise_()
                mw.activateWindow()
                reviewer.refresh_if_needed()
            reply()
        elif command == "reviewSummaryAction":
            study.act(args, reply)
        elif command == "previewFace":
            from orbit_card import render_card_side
            def read_face(col):
                card = col.get_card(args["cardId"])
                return {"face": render_card_side(card, args["side"], args["typedAnswer"]), "deck": col.decks.name(card.current_deck_id()),
                        "template": card.template()["name"], "noteType": card.note_type()["name"], "tags": card.note().tags}
            QueryOp(parent=mw, op=read_face, success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "openOcclusionCopy":
            from occlusion_copy import open_copy
            open_copy(mw, args, reply)
        elif command == "previewCard":
            show_preview(mw.col.get_card(args["cardId"]))
            reply()
        elif command == "editCard":
            card = mw.col.get_card(args["cardId"])
            aqt.dialogs.open("Browser", mw, card=card, search=(f"cid:{card.id}",))
            reply()
        elif command == "customStudyOptions":
            QueryOp(parent=mw, op=lambda col: custom_study.options(col, args["deckId"]), success=reply).failure(
                lambda e: reply(error=e)).run_in_background()
        elif command == "applyCustomStudy":
            CollectionOp(mw, lambda col: custom_study.apply(col, args)).success(
                lambda result: reply(result.value)).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoCustomStudy":
            CollectionOp(mw, lambda col: custom_study.tickets.undo(col, args["ticket"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "deckLimits":
            QueryOp(parent=mw, op=lambda col: deck_limits.options(col, args["deckId"]), success=reply).failure(
                lambda e: reply(error=e)).run_in_background()
        elif command == "saveDeckLimits":
            CollectionOp(mw, lambda col: deck_limits.save(col, args)).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "previewDeleteDeck":
            QueryOp(parent=mw, op=lambda col: deck_deletion.preview(col, args["deckId"]),
                    success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "deleteDeck":
            CollectionOp(mw, lambda col: deck_deletion.remove(col, args["ticket"])).success(
                lambda result: reply({"canUndo": result.can_undo})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoDeleteDeck":
            CollectionOp(mw, lambda col: deck_deletion.tickets.undo(col, args["ticket"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "organizeDeckOptions":
            QueryOp(parent=mw, op=lambda col: deck_organization.options(col,args["deckId"]),
                    success=reply).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "organizeDeck":
            CollectionOp(mw, lambda col: deck_organization.organize(col,args)).success(
                lambda result: reply({"path":result.path,"canUndo":result.can_undo})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "undoOrganizeDeck":
            CollectionOp(mw, lambda col: deck_organization.tickets.undo(col,args["ticket"])).success(
                lambda _:reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "pinDeck":
            CollectionOp(mw, lambda col: pin_deck(col, args["deckId"], args["pinned"])).success(
                lambda _: reply()).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "setSidebar":
            mw.pm.profile["orbitSidebarCollapsed"] = args["collapsed"]
            mw.pm.save()
            reply()
        elif command == "createDeck":
            CollectionOp(mw, lambda col: create_deck(col, args["name"])).success(
                lambda result: reply({"id": result.id})).failure(lambda e: reply(error=e)).run_in_background()
        elif command == "native":
            action = args["action"]
            if action == "sync" and (sync.collection_active or mw.media_syncer.is_syncing()):
                reply()
                return
            if action == "sync" and not mw.pm.sync_auth():
                raise ValueError("Open Sync and sign in to your account.")
            did = args.get("deckId")
            if did is not None:
                if not mw.col.decks.get(did, default=False):
                    raise ValueError("This deck no longer exists.")
                if action != "study":
                    mw.col.decks.select(did)
            if action in ("study", "advanced"):
                if action == "study":
                    if study is None:
                        raise ValueError("Open the Electron study window to review this deck.")
                    study.start(did if did is not None else mw.col.decks.selected())
                else:
                    mw.moveToState("deckBrowser")
                mw.show()
                mw.raise_()
                mw.activateWindow()
            elif action == "addNote" and args.get("modelId"):
                editor = aqt.dialogs.open("AddCards", mw)
                editor.reopen(mw, did, args["modelId"])
            elif action == "options":
                display_options_for_deck_id(did)
            else:
                actions = {"addNote": mw.onAddCard, "browser": mw.onBrowse,
                           "statistics": mw.onStats, "import": mw.onImport, "export": mw.onExport,
                           "sync": mw.on_sync_button_clicked, "settings": mw.onPrefs,
                           "profiles": mw.unloadProfileAndShowProfileManager}
                actions[action]()
            reply()
        else:
            raise ValueError("Unknown workspace command.")
    except Exception as error:
        reply(error=error)
