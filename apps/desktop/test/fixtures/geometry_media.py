"""A small geometry deck with distinct lesson diagrams and an audio attachment."""
import math
from pathlib import Path
import struct
import wave
from aqt.qt import QColor, QImage, QPainter, QPen, QPointF, QPolygonF, QRectF, Qt


def diagram(path, sides, colour):
    image = QImage(360, 200, QImage.Format.Format_RGB32)
    image.fill(QColor("#f7f9fb"))
    painter = QPainter(image)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    center = QPointF(180, 100)
    painter.setPen(QPen(QColor(colour), 3))
    tint = QColor(colour)
    tint.setAlpha(40)
    painter.setBrush(tint)
    if sides:
        points = [QPointF(180+76*math.cos(i*math.tau/sides-math.pi/2),
                          100+76*math.sin(i*math.tau/sides-math.pi/2)) for i in range(sides)]
        painter.drawPolygon(QPolygonF(points))
        dotted = QPen(QColor(colour), 1.5, Qt.PenStyle.DashLine)
        painter.setPen(dotted)
        for point in points:
            painter.drawLine(center, point)
    else:
        painter.drawEllipse(QRectF(107,27,146,146))
        painter.drawLine(center, QPointF(253,100))
    painter.end()
    assert image.save(str(path))


def seed_media(col, base):
    deck = col.decks.add_normal_deck_with_name("Geometry").id
    files = [("Circle radius.png",0,"#397ca0"),("Equilateral triangle.png",3,"#ab6d31"),
             ("Square diagonals.png",4,"#5a71a9"),("Regular pentagon.png",5,"#567f65"),
             ("Regular hexagon.png",6,"#9d6279"),("Regular octagon.png",8,"#5f7993")]
    for name, sides, colour in files:
        path = base/name
        diagram(path,sides,colour)
        name = col.media.add_file(str(path))
        note = col.new_note(col.models.by_name("Basic"))
        note.fields = ["Identify the highlighted construction.", f'<img src="{name}">']
        note.tags = ["geometry", "plane-figures"]
        col.add_note(note, deck)
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 200"><g fill="none" stroke="#4687a5" stroke-width="3"><path d="M70 155L255 43M70 155H295"/><path d="M132 155A62 62 0 0 0 123 123"/></g></svg>'
    col.media.write_data("Acute angle.svg", svg.encode())
    path = base/"Concert A.wav"
    with wave.open(str(path),"wb") as audio:
        audio.setparams((1,2,8000,0,"NONE",""))
        audio.writeframes(b"".join(struct.pack("<h", int(9000*math.sin(math.pi*t/12000)**2*math.sin(2*math.pi*440*t/8000))) for t in range(12000)))
    col.media.add_file(str(path))
    for n in range(6):
        col.media.write_data(f"Worksheet {n+1}.txt", f"Draw a polygon with {3+n} sides.".encode())
    return deck
