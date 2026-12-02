"""Read browser template faces without changing the active Anki browser columns."""
from anki.errors import TemplateError
from card_content import PLAY


def note_faces(col, cid):
    backend = col._backend

    def html(nodes, question):
        text = "".join(node.text if node.WhichOneof("value") == "text" else node.replacement.current_text
                       for node in nodes)
        media = backend.extract_av_tags(text=text, question_side=question)

        def pretty(match):
            index = int(match[2])
            if index >= len(media.av_tags):
                return match[0]
            tag = media.av_tags[index]
            if tag.WhichOneof("value") == "sound_or_video":
                return "🔉" + tag.sound_or_video + "🔉"
            return "💬" + tag.tts.field_text + "💬"

        return PLAY.sub(pretty, media.text)

    try:
        rendered = backend.render_existing_card(card_id=cid, browser=True, partial_render=True)
        front = html(rendered.question_nodes, True)
        back = html(rendered.answer_nodes, False).removeprefix(front)
    except TemplateError as error:
        front = back = str(error)
    return {key: backend.html_to_text_line(text=side, preserve_media_filenames=True)
            for key, side in (("question", front), ("answer", back))}
