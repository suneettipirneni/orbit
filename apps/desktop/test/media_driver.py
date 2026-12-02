from qt_workflow import run
from media_workflow import exercise_media
from aqt.qt import QApplication, Qt

QApplication.setAttribute(Qt.ApplicationAttribute.AA_DontUseNativeDialogs)
run(exercise_media)
