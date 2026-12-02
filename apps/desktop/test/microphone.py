from PyQt6.QtWebEngineCore import QWebEnginePermission
from aqt.qt import QUrl


def request_microphone(prompts, workspace_url, permission):
    workspace = QUrl(workspace_url)
    origin = permission.origin()
    if (permission.permissionType() != QWebEnginePermission.PermissionType.MediaAudioCapture
            or (origin.scheme(), origin.host(), origin.port()) !=
               (workspace.scheme(), workspace.host(), workspace.port())):
        permission.deny()
        return
    def answer(accepted):
        if permission.isValid():
            if accepted:
                permission.grant()
            else:
                permission.deny()
    prompts.ask("Record audio?", "Allow Orbit to use the microphone for this recording?", "Allow recording", answer)
