"""Exercise actual scheduler question, reveal, and grade across representative card contents."""
from time import monotonic
import os
from pathlib import Path
import aqt
from fixtures.review_content import seed_review
from qt_workflow import button, run, visible


def evaluate(view, script):
    result = []
    view.page().runJavaScript(script, result.append)
    yield lambda: bool(result)
    return result[0]


def ready(view, script):
    deadline = monotonic() + 8
    while not (yield from evaluate(view, script)):
        assert monotonic() < deadline, script


def exercise(window, base):
    yield visible("Study queue")
    mw = aqt.mw
    cases = seed_review(mw.col)
    yield "window.dispatchEvent(new Event('orbit:refresh'));true"
    yield button("Field observations")
    yield button("Study deck")
    front = {
        "figure": "document.querySelector('figure img')?.naturalWidth > 0",
        "playback": "document.querySelector('video')?.videoWidth > 0",
        "math": "!!document.querySelector('mjx-container')",
        "languages": "!!document.querySelector('[lang=ar]')",
        "typed": "!!document.querySelector('input#typeans')",
        "cloze": "document.querySelector('.cloze')?.textContent==='satellite' && getComputedStyle(document.querySelector('.cloze')).borderBottomStyle==='dashed'",
        "cloze-rich": """document.querySelector('.cloze em')?.textContent==='event' &&
            document.querySelector('.orbit-blank')?.textContent==='…' &&
            document.querySelector('.orbit-blank')?.getAttribute('aria-label')==='Blank' &&
            getComputedStyle(document.querySelector('.cloze')).backgroundColor==='rgba(0, 0, 0, 0)' &&
            getComputedStyle(document.querySelector('.orbit-blank')).backgroundColor!=='rgba(0, 0, 0, 0)' &&
            document.querySelector('.cloze-inactive')?.textContent==='Moon'""",
        "occlusion": "document.querySelector('#image-occlusion-canvas')?.width > 0",
        "custom": "getComputedStyle(document.querySelector('#custom')).fontSize==='19px'",
        "speech": "!!document.querySelector('.replay-button')",
        "fallback": "document.querySelector('img[alt]')?.complete && !document.querySelector('img[alt]').naturalWidth",
        "embedded": "document.querySelector('iframe')?.contentDocument?.body?.innerText.includes('Local observation log')",
        "latex": "document.querySelector('img.latex')?.naturalWidth > 0",
    }
    back = {"typed":"!!document.querySelector('.typeBad')",
            "cloze-rich":"document.querySelector('.orbit-cloze-extra img')?.naturalWidth > 0",
            "occlusion":"document.querySelector('#qa').textContent.includes('First quarter.')",
            "cloze":"document.querySelector('.cloze')?.textContent==='Moon' && getComputedStyle(document.querySelector('.cloze')).borderBottomStyle==='solid'",
            "playback":"document.querySelector('audio')?.readyState >= 2 && !!document.querySelector('.replay-button')"}
    shots = Path(os.environ.get("ORBIT_SCREEN_DIR", base))
    seen = set()
    while len(seen) < len(cases):
        yield lambda: mw.state == "review" and mw.reviewer.state == "question" and mw.reviewer.card.id not in seen
        cid = mw.reviewer.card.id
        seen.add(cid)
        case = cases[cid]
        print("Reviewing",case,flush=True)
        prompt_y = None
        for side in ("front", "back"):
            footer = "#ansbut" if side == "front" else "button[data-ease]"
            yield from ready(mw.bottomWeb, f"document.querySelectorAll('{footer}').length === {1 if side == 'front' else 4}")
            if script := (front if side == "front" else back).get(case):
                yield from ready(mw.web, script)
            if case == "disclosure" and side == "front":
                mw.web.eval("document.querySelector('summary').click()")
                yield from ready(mw.web, "document.querySelector('details').open")
            for width, height in [(1440,850), (400,570)]:
                mw.resize(width,height)
                yield from ready(mw.web, f"innerWidth === {width}")
                # Allow native layout and delayed web content measurements to settle.
                end = monotonic() + .16
                yield lambda: monotonic() > end
                result = yield from evaluate(mw.web, "[document.documentElement.scrollWidth,innerWidth]")
                assert result[0] <= result[1]+1, (case,side,width,result)
                if case == "cloze-rich" and side == "back" and width == 400:
                    yield from ready(mw.web, """(()=>{const mark=document.querySelectorAll('.cloze')[1];
                        const lines=Array.from(mark.getClientRects());
                        return lines.length>1 && lines.every(r=>r.left>=0 && r.right<=innerWidth)})()""")
                if width == 400 and case not in ("custom", "speech"):
                    yield from ready(mw.web, """(()=>{const face=document.querySelector('.orbit-face');
                        return face && face.getBoundingClientRect().left===0 &&
                        Math.abs(face.clientWidth-document.documentElement.clientWidth)<=1 &&
                        getComputedStyle(face).borderTopWidth==='0px'})()""")
                if case == "disclosure" and side == "front":
                    yield from ready(mw.web, "document.documentElement.scrollHeight>innerHeight")
                if width == 1440 and case in ("figure", "playback"):
                    if side == "front":
                        prompt_y = mw.web.y()
                    else:
                        assert abs(mw.web.y()-prompt_y) <= 2, (case,prompt_y,mw.web.y())
                assert mw.bottomWeb.y()+mw.bottomWeb.height() <= mw.centralWidget().height()
                if case == "occlusion":
                    mask = """(()=>{const c=document.querySelector('#image-occlusion-canvas');
                        return c.getContext('2d').getImageData(c.width*.22,c.height*.3,1,1).data[3]})()"""
                    if side == "front":
                        yield from ready(mw.web, mask + " > 0")
                    else:
                        yield from ready(mw.web, mask + " === 0")
                if case == "data":
                    selector = "pre" if side == "back" else ".orbit-table-scroll"
                    yield from ready(mw.web, f"""(()=>{{const e=document.querySelector('{selector}');
                        e.scrollLeft=e.scrollWidth;return e.scrollLeft>0 && e.scrollLeft+e.clientWidth>=e.scrollWidth-2}})()""")
                    mw.web.eval(f"document.querySelector('{selector}').scrollLeft=0")
                yield from ready(mw.bottomWeb, f"""Array.from(document.querySelectorAll('{footer}')).every(b=>{{
                    const box=b.getBoundingClientRect();return box.width>=44 && box.x>=0 && box.right<=innerWidth+1
                    && box.bottom<=innerHeight+1 && parseFloat(getComputedStyle(b).borderTopLeftRadius)>=box.height/2}})""")
                if case == "prose" and side == "back":
                    yield from ready(mw.web, "document.documentElement.scrollHeight > innerHeight")
                    yield from ready(mw.web, "(window.scrollTo(0,document.documentElement.scrollHeight), scrollY>0 && document.documentElement.scrollHeight-innerHeight-scrollY<2)")
                if "ORBIT_SCREEN_DIR" in os.environ:
                    assert mw.grab().save(str(shots / f"review-{case}-{side}-{width}.png"))
            if side == "front":
                if case == "playback":
                    mw.web.eval("document.querySelector('video').play()")
                    yield from ready(mw.web,"document.querySelector('video').ended")
                if case == "speech":
                    assert mw.reviewer.card.question_av_tags()[0].lang == "en_US"
                if case == "typed":
                    mw.web.eval("document.querySelector('#typeans').value='Eorth'")
                if case == "custom":
                    mw.web.eval("document.querySelector('a.hint').click()")
                    yield from ready(mw.web, "document.querySelector('#qa').innerText.includes('Look for the terminator.')")
                mw.bottomWeb.eval("document.getElementById('ansbut').click()")
            else:
                mw.bottomWeb.eval("document.querySelector('button[data-ease=\"4\"]').click()")
        print("Verified",case,flush=True)
    yield lambda: mw.state == "overview"
    assert mw.col.db.scalar("select count(*) from revlog where ease=4") == len(cases)
    mw.close()


run(exercise)
