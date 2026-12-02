import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { python } from "../../collection/test/legacy-engine.ts";
import {
  renderExportCard,
  createExportRenderDiagnostics,
  type ExportCardInput,
} from "../src/node/template/render.ts";

type Example = {
  q: string;
  a?: string;
  front?: string;
  back?: string;
  cloze?: boolean;
  ord?: number;
  lang?: string;
};
const examples: Example[] = [
  { q: "{{Front}}", a: "[{{FrontSide}}] {{Back}}" },
  {
    q: " {{ Front }} | {{Card}}/{{Type}} {{Tags}}  {{CardID}}",
    a: "{{Deck}} • {{Subdeck}} • {{CardFlag}} • {{c1}}",
  },
  {
    q: "{{#Front}}{{^c2}}{{Front}}{{/c2}}{{/Front}}{{#c1}}|{{Back}}{{/c1}}",
    a: "{{text:FrontSide}}",
  },
  { q: "{{Front}}{{^Back}} EMPTY{{/Back}}", back: "\t<div />\n<br> </DIV>" },
  { q: "{{Front}}{{#Back}} PRESENT{{/Back}}", back: "\u00a0" },
  { q: "{{Front}}{{#Back}} PRESENT{{/Back}}", back: "<br   >" },
  { q: "{{Front}} <!-- {{Unknown}} {{#mismatch}} --> {{#c+5}}ignore{{/c+5}}" },
  { q: "{{Front}} <!--unterminated {{Back}}" },
  { q: "{{Front}} stray {{ and braces }}" },
  { q: "{{Front}} stray {{ and braces" },
  { q: "{{Front}} }} {{never:}} {{FrontSide}}", a: "{{raw:FrontSide}}" },
  {
    q: "  {{=<% %>=}}{{=<% %>=}}\n<%Front%> {{Bad}} <%#Back%><%Back%><%/Back%>",
    a: "{{FrontSide}}",
  },
  { q: "{{{Front}}} {{Front}}" },
  {
    q: "{{x:y:Front}}::{{text:unknown:Front}}::{{type:Front}}::{{type:cloze:Front}}",
    a: "{{FrontSide}} {{Back}}",
  },
  { q: "fixed HTML", a: "{{Missing}}" },
  { q: "{{#Front}}{{Back}}{{/Front}}", back: " <br /> " },
  { q: "{{Front}}", a: "{{#Missing}}{{FrontSide}}{{/Missing}}" },
  { q: "{{#Front}}{{/Back}}" },
  { q: "{{/Back}}" },
  { q: "{{#Front}}" },
  { q: "{{Front}}{{^Front}}{{Bad}}{{/Front}}" },
  { q: "{{text:<&>}}" },
  { q: "{{#FrontSide}}hidden{{/FrontSide}}" },
  { q: "{{#c4294967296}}bad{{/c4294967296}}" },
  {
    q: "{{cloze:Text}}",
    a: "{{FrontSide}} – {{cloze:Text}}",
    cloze: true,
    front: "{{c1::あ::hint}}and {{c2::い}}",
  },
  { q: "{{cloze:Text}}", a: "{{Bad}}", cloze: true, front: "{{c1::one}}", ord: 1 },
  ...["de", "en-AU", "zh-HK", "pt-PT", "pt-BR", "nl", "tl", "af", "zz"].map((lang) => ({
    q: "{{Back}}",
    back: "",
    lang,
  })),
  { q: "{{#Front}}{{/Back}}", lang: "de" },
  { q: "{{cloze:Text}}", cloze: true, ord: 1233, front: "{{c1::one}}", lang: "ar-SA" },
  { q: "{{^Text}}hidden{{/Text}}", cloze: true, front: "{{c1::active}}" },

  { q: "{{cloze:Text}}", cloze: true, ord: 11, front: "{{c1::one}}", lang: "ja" },
];

test("TypeScript matches complete native render nodes and errors for saved templates", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-full-templates-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const oracle = execFileSync(
    python,
    [
      "-c",
      `
import json,sqlite3,sys
from pathlib import Path
from anki.collection import Collection
from anki._backend import RustBackend
from anki.notetypes_pb2 import Notetype
path=str(Path(sys.argv[1])/'collection.anki2')
cases=json.load(sys.stdin)
c=Collection(path)
did=c.decks.id('Study::日本語')
data={}
for cloze in (False,True):
    nt=c.models.by_name('Cloze' if cloze else 'Basic')
    n=c.new_note(nt)
    n.fields=['{{c1::X}}' if cloze else 'X','Y']
    n.tags=['Red','青']
    c.add_note(n,did)
    data[cloze]=(nt,n.id,n.card_ids()[0])
c.close()
results=[]
for ex in cases:
    cloze=ex.get('cloze',False)
    nt,nid,cid=data[cloze]
    flds=[ex.get('front','<b>Front</b>[sound:test.wav]'),ex.get('back','Back')]
    q=ex['q']
    a=ex.get('a','{{FrontSide}} <hr id=answer> answered')
    ordinal=ex.get('ord',0)
    db=sqlite3.connect(path)
    db.create_collation('unicase',lambda a,b:(a>b)-(a<b))
    cfg=Notetype.Template.Config.FromString(db.execute('select config from templates where ntid=? and ord=0',(nt['id'],)).fetchone()[0])
    cfg.q_format=q
    cfg.a_format=a
    db.execute('update templates set config=? where ntid=? and ord=0',(cfg.SerializeToString(),nt['id']))
    db.execute('update notes set flds=? where id=?',(chr(31).join(flds),nid))
    db.execute('update cards set flags=3,ord=? where id=?',(ordinal,cid))
    db.commit()
    db.close()
    lang=ex.get('lang','en')
    c=Collection(path,backend=RustBackend(langs=[lang]))
    try:
        item={'input':{'questionTemplate':q,'answerTemplate':a,
          'fields':dict(zip([f['name'] for f in nt['flds']],flds)),'tags':c.get_note(nid).tags,
          'noteTypeName':nt['name'],'deckName':'Study::日本語','templateName':nt['tmpls'][0]['name'],'cardOrdinal':ordinal,
          'cardId':str(cid),'flags':3,'isCloze':cloze,'language':lang}}
        if lang!='en': item['resources']=json.loads(c.i18n_resources(['card_template_rendering']))
        try:
            r=c._backend.render_existing_card(card_id=cid,browser=False,partial_render=False)
            def text(nodes):return ''.join(n.text if n.HasField('text') else n.replacement.current_text for n in nodes)
            item['expected']={'question':text(r.question_nodes),'answer':text(r.answer_nodes)}
        except Exception as e: item['error']=str(e)
        results.append(item)
    finally:
        c.close()
print(json.dumps(results,ensure_ascii=True))
`,
      dir,
    ],
    { input: JSON.stringify(examples), encoding: "utf8" },
  );
  const cases = JSON.parse(oracle) as {
    input: ExportCardInput;
    resources?: { langs: string[]; resources: string[] };
    error?: string;
    expected?: { question: string; answer: string };
  }[];
  for (const [index, item] of cases.entries()) {
    if (item.resources) {
      const override = {
        ...item.input,
        diagnostics: createExportRenderDiagnostics(item.resources),
      };
      if (item.error) assert.throws(() => renderExportCard(override), { message: item.error });
      else assert.deepEqual(renderExportCard(override), item.expected);
    }
    if (item.error)
      assert.throws(
        () => renderExportCard(item.input),
        { message: item.error },
        "example " + index,
      );
    else assert.deepEqual(renderExportCard(item.input), item.expected, "example " + index);
  }
});

test("special field names preserve user field values and FrontSide retains its reserved behavior", () => {
  const input: ExportCardInput = {
    questionTemplate:
      "{{Tags}} {{Type}} {{Deck}} {{Subdeck}} {{CardFlag}} {{Card}} {{CardID}} {{c1}}",
    answerTemplate: "{{#FrontSide}}{{text:FrontSide}}{{/FrontSide}}",
    fields: Object.fromEntries(
      ["Tags", "Type", "Deck", "Subdeck", "CardFlag", "Card", "CardID", "c1", "FrontSide"].map(
        (key) => [key, "note-" + key],
      ),
    ),
    tags: [],
    noteTypeName: "Model",
    deckName: "Study",
    templateName: "Card 1",
    cardId: 123,
    flags: 0,
    isCloze: false,
    cardOrdinal: 0,
  };
  const text =
    "note-Tags note-Type note-Deck note-Subdeck note-CardFlag note-Card note-CardID note-c1";
  assert.deepEqual(renderExportCard(input), { question: text, answer: text });
});
