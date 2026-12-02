from aqt.operations import QueryOp, on_op_finished
from profile_backups import backup_summary, save_backup_settings


def guard_automatic_backups(mw):
    # Anki's timer calls this even while restoring_backup suppresses backups on close.
    create = mw._create_backup_with_progress
    def create_if_enabled(user_initiated):
        if user_initiated or not mw.restoring_backup:
            create(user_initiated=user_initiated)
    mw._create_backup_with_progress = create_if_enabled


def dispatch_backup(mw, command, args, reply):
    folder = mw.pm.backupFolder()
    profile = mw.pm.name
    current = mw.col

    def read(col):
        if col is not current or mw.pm.name != profile:
            raise ValueError("The open profile changed. Reopen Backups.")
        if command == "saveBackupSettings":
            if args["profile"] != profile:
                raise ValueError("The open profile changed. Reopen Backups.")
            return save_backup_settings(col, args["previous"], args["settings"])
        if command == "backupSummary":
            return backup_summary(col)
        if command == "createBackup":
            return col.create_backup(backup_folder=folder, force=True, wait_for_completion=True)
    if command == "saveBackupSettings":
        def saved(changes):
            if mw.col is current:
                on_op_finished(mw, changes, None)
            reply()
        QueryOp(parent=mw, op=read, success=saved).failure(lambda error: reply(error=error)).run_in_background()
        return
    def finished(value):
        if mw.col is not current or mw.pm.name != profile:
            reply(error="The open profile changed. Reopen Backups.")
        else:
            reply(value)
    QueryOp(parent=mw, op=read, success=finished).failure(lambda exc: reply(error=exc)).run_in_background()
