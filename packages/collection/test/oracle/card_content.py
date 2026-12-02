"""Separate the text and media in a rendered card side for the information view."""
from html.parser import HTMLParser
from urllib.parse import unquote
import re

from anki.collection import StripHtmlMode
from anki.sound import SoundOrVideoTag

PLAY = re.compile(r"\[anki:play:([qa]):(\d+)\]")


class MediaReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.media = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        src = values.get("src")
        if tag not in ("img", "source", "audio", "video") or not src:
            return
        name = unquote(src)
        if any(c in name for c in ("/", "\\", ":", "\0")):
            self.media.append({"kind": "label", "name": values.get("alt") or "External media"})
        else:
            self.media.append({"kind": "image" if tag == "img" else "av", "name": name})


def card_content(col, html, rendered):
    refs = MediaReferences()
    refs.feed(html)

    def collect(match):
        tags = rendered.question_av_tags if match[1] == "q" else rendered.answer_av_tags
        index = int(match[2])
        if index < len(tags):
            item = tags[index]
            if isinstance(item, SoundOrVideoTag):
                refs.media.append({"kind": "av", "name": item.filename})
            else:
                refs.media.append({"kind": "label", "name": "Text to speech · " + item.lang})
        return " "

    text = col._backend.strip_html(text=PLAY.sub(collect, html), mode=StripHtmlMode.NORMAL).strip()
    return text, refs.media
