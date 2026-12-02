"""Populate real study cards and local media for the review-window layout audit."""
from pathlib import Path
from shutil import copyfile
import wave


def seed_review(col):
    media = Path(col.media.dir())
    for filename in ["lunar-phases.png", "lunar-phases.webm"]:
        copyfile(Path(__file__).with_name(filename), media / filename)
    with wave.open(str(media / "pulse.wav"), "wb") as wav:
        wav.setparams((1, 1, 8000, 0, "NONE", "not compressed"))
        wav.writeframes(bytes([128]) * 1600)
    deck = col.decks.id("Field observations")
    preset = col.decks.config_dict_for_deck_id(deck)
    preset["autoplay"] = False
    col.decks.update_config(preset)
    cards = {}

    def add(case, model, fields, ordinal=0):
        note = col.new_note(col.models.by_name(model))
        for field, value in fields.items():
            note[field] = value
        col.add_note(note, deck)
        for card in note.cards():
            if card.ord == ordinal:
                cards[card.id] = case
            else:
                col.sched.suspend_cards([card.id])

    def basic(case, question, answer):
        add(case, "Basic", {"Front": question, "Back": answer})

    paragraph = ("A lunar day runs from sunrise to sunrise. An observer on the Moon "
                 "watches the Sun return to the same longitude as the Moon orbits Earth. ")
    basic("prose", '<p>How do the observing periods differ?</p>' + '<p>'+paragraph*3+'</p>',
          '<p>'+paragraph*2+'</p>' + ('<p>'+paragraph+'</p>')*20 +
          '<ol><li>Rotate once relative to the stars.</li><li>Return to local noon.</li></ol><p>End of observation.</p>')
    table = '<table><caption>Lunar observing log</caption><tbody>' + ''.join(
        '<tr>'+''.join(f'<td>Station&nbsp;{j+1} / {i+1}</td>' for j in range(10))+'</tr>'
        for i in range(4))+'</tbody></table>'
    basic("data", "Compare the observing stations."+table, '<pre><code>observations = [' +
          ', '.join(str(i) for i in range(80))+']</code></pre><p>Last station: South ridge.</p>')
    basic("figure", 'Name the phase sequence.<figure><img src="lunar-phases.png" width="1200"><figcaption>Phases as seen from Earth</figcaption></figure>',
          '<p>Waxing crescent, first quarter, waxing gibbous, full Moon.</p>')
    basic("playback", 'Watch the sequence.<video width="1280" controls muted preload="auto" src="lunar-phases.webm"></video>',
          '<p>Listen to the timing cue.</p><audio controls preload="auto" src="pulse.wav"></audio> [sound:pulse.wav]')
    basic("math", r'Which relationship gives the orbital period? \[T^2={4\pi^2 a^3 \over GM}\]',
          r'For fixed mass, \(T\propto a^{3/2}\).')
    basic("languages", '<div dir="rtl" lang="ar">متى يكتمل القمر؟</div>',
          '<ruby>満月<rt>まんげつ</rt></ruby><p>🌕</p>')
    add("reverse", "Basic (and reversed card)", {"Front":"Full Moon","Back":"🌕"}, 1)
    add("optional", "Basic (optional reversed card)", {"Front":"Earth","Back":"地球","Add Reverse":"yes"}, 1)
    add("typed", "Basic (type in the answer)", {"Front":"Name our planet.","Back":"Earth"})
    add("cloze", "Cloze", {"Text":"The {{c1::Moon::satellite}} orbits Earth.","Back Extra":"About once a month."})
    basic("basic", "What orbits Earth about once a month?", "The Moon.")
    add("cloze-rich", "Cloze", {
        "Text":"<p>This {{c1::lunar eclipse::<em>event</em>}} happens when Earth comes between the Sun and the {{c2::Moon}}.</p><p>Earth casts a shadow on the {{c1::part of the lunar surface that would otherwise receive direct sunlight}}.</p>",
        "Back Extra":'<figure><img src="lunar-phases.png"><figcaption>A lunar eclipse occurs at full Moon.</figcaption></figure>',
    })
    col.add_image_occlusion_notetype()
    add("occlusion", "Image Occlusion", {"Header":"Which phase is hidden?", "Image":'<img src="lunar-phases.png">',
        "Occlusion":"{{c1::image-occlusion:rect:left=.1:top=.1:width=.4:height=.5:oi=1}}","Back Extra":"First quarter."})
    model = col.models.copy(col.models.by_name("Basic"))
    model["tmpls"][0]["qfmt"] = '<section id="custom">{{Front}}</section>{{hint:Back}}'
    model["css"] += '\n#custom {color:rgb(26,54,89);font-size:19px}'
    col.models.update_dict(model)
    add("custom", model["name"], {"Front":"Read the observing notes.","Back":"Look for the terminator."})
    basic("disclosure", '<details><summary>Open the altitude profile</summary><svg width="280" height="1300" viewBox="0 0 280 1300"><path d="M20 1270L140 30L260 1270Z" fill="#5d99b8"/></svg></details>',
          'The peak is at the center.')
    basic("fallback", '<img src="absent.png" alt="Missing observation chart">', '')
    basic("identifier", 'Identify this catalog entry: ' + 'ABCDEFGHIJ'*48, 'Catalog identifiers are case-sensitive.')
    basic("embedded", '<iframe width="900" height="180" title="Observation" srcdoc="<p>Local observation log</p>"></iframe>',
          'The log is embedded in the question.')
    tts = col.models.copy(col.models.by_name("Basic"))
    tts["tmpls"][0]["qfmt"] = '{{Front}} {{tts en_US:Front}}'
    col.models.update_dict(tts)
    add("speech", tts["name"], {"Front":"Listen to the place name.","Back":"Greenwich"})
    # A cached equation is how imported decks display LaTeX on machines without TeX.
    latex = col.models.copy(col.models.by_name("Basic"))
    latex["latexsvg"] = True
    col.models.update_dict(latex)
    source = "[latex]$T^2$[/latex]"
    cached = col._backend.extract_latex(text=source, svg=True, expand_clozes=False).latex[0]
    col.media.write_data(cached.filename, b'<svg xmlns="http://www.w3.org/2000/svg" width="52" height="42"><text y="34" font-size="32">T<tspan dy="-14" font-size="18">2</tspan></text></svg>')
    add("latex", latex["name"], {"Front":"Read the exponent. " + source, "Back":"Two."})
    return cards
