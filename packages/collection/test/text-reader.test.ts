import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TextImportContext, TextPreview } from "@orbit/contracts";
import { python } from "./legacy-engine.ts";
import { readTextMetadata } from "../src/text-import/metadata.ts";
import { iterateTextRows } from "../src/text-import/reader.ts";

test("metadata agrees with pinned Anki for directives, sniffing, previews and field mapping", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-text-meta-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const samples = [
    '\ufefftags:glob  台灣\r\n#separator:Comma,,,,\r\n#html:true|||\n#deck: French :: verbs \n#notetype:basic\n#columns:Back,Front,Ignore\n#match scope:notetype + deck\n#if matches:keep current\n"say ""bonjour""",<b>front</b>,red\n"multi\n# keep",<img src="é.png">,blue\n',
    "#separator:pipe\n#notetype column:1\n#deck column:2\n#tags column:5\n#guid column:6\n#tags: a　b\nBasic|New Deck|Front|Back|green|g\n",
    "#columns:Back\tcustom\tFront\n#deck:uncreated\n#notetype:unrecognized\nq;a;m\n",
    "#tags column:3  ,\n#deck column:1\n#gUiD CoLuMn:4\n#html:false\nx,y,j,id,z\n",
    "#separator: \na b\nc<br>\n#ignored\n",
    'a,b\nfirst\nfirst,second,extra\n"a ""quote""","a\r\n# quoted comment"\n🪐'.repeat(2),
    '#separator:comma\n#html:true\n"' +
      "🪐".repeat(88) +
      '","a<br>b <img src=x.png> [sound:s.mp3] <script>ignore</script> &copy;"\n',
    '#html:true\n#separator:pipe\nA|<audio src="a>b.ogg"><source src=foo.mp3>\nB|<br> &unknown; &amp; [[type:a]]\n',
    "#columns:Front\tBack\tTags\n#deck:12345\n#notetype:777\n1|2|3\n",
    "#notetype column:3\n#notetype:Basic\n#deck column:2\n#deck:French::verbs\n#separator:tab\na\tq\n",
    "#tags:first\n\n#tags:second\n,\n",
    '#columns:"Back"\t"Front"\t"extra"\n#guid column:3\nhi:there,x\n',
    "front without separator\nfallback\n",
    "☃".repeat(2731) + "a\nq\tb",
    "#separator:tab\n#html:true\nFront\tBack\tTags\n",
    '#separator:comma\n""\n#trailing comment',
    "\ufeff" + "a".repeat(8189) + "|still-one-field",
    "tags:legacy\n\ufeff#skip this\na,b",
    "#separator:tab\n#columns:Tags\tFront\tBack\nblue\tq\ta",
    "#separator:tab\n#columns:Front\tBack\tOther\tTags\nq\ta\tred\tblue",
    "#separator:tab\n#deck:STRASSE\nfront\tback",
    "#deck::French:::Verbs:\nfront\tback",
    "#deck:French::\tV\u007ferbs\nfront\tback",
    "#deck:French::::Cards\nfront\tback",
  ];
  const settings = samples.map((_, index) => (index === 14 ? 4 : null));
  await Promise.all(samples.map((content, i) => writeFile(join(dir, i + ".txt"), content)));
  const setup = JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import json,sys
from pathlib import Path
from anki.collection import Collection
def describe(types, m):
    return {
        'delimiter':m.delimiter, 'fixedDelimiter':m.force_delimiter, 'fixedHtml':m.force_is_html,
        'deckColumn':m.deck_column, 'deckName':m.deck_name, 'typeColumn':m.notetype_column,
        'guidColumn':m.guid_column, 'labels':list(m.column_labels), 'rows':[list(r.vals) for r in m.preview],
        'types':types,'defaults':{
            'deckId':m.deck_id or None, 'typeId':m.global_notetype.id or None, 'fields':list(m.global_notetype.field_columns),
            'tagsColumn':m.tags_column, 'html':m.is_html, 'duplicates':m.dupe_resolution, 'scope':m.match_scope,
            'tags':' '.join(m.global_tags), 'updatedTags':' '.join(m.updated_tags)
        }
    }
dir=Path(sys.argv[1])
c=Collection(str(dir/'collection.anki2'))
try:
    c.decks.id("French::Verbs")
    c.decks.id("12345")
    c.decks.id("Straße")
    c.decks.id("French::blank::Cards")
    c.set_config('csvDuplicateResolution',2)
    c.set_config('matchScope',1)
    types=[{'id':m['id'],'name':m['name'],'fields':c.models.field_names(m)} for m in c.models.all()]
    expected=[]
    for i,override in enumerate(json.loads(sys.argv[2])):
        m=c.get_csv_metadata(str(dir/(str(i)+'.txt')),override)
        expected.append(describe(types,m))
    defaults=c.defaults_for_adding(current_review_card=None)
    context={'types':expected[0]['types'],'decks':[{'name':x.name,'id':x.id} for x in c.decks.all_names_and_ids()],
      'defaultDeckId':defaults.deck_id,'defaultTypeId':defaults.notetype_id,'duplicates':2,'scope':1}
    print(json.dumps({'expected':expected,'context':context},ensure_ascii=True))
finally:
    c.close()
`,
        dir,
        JSON.stringify(settings),
      ],
      { encoding: "utf8" },
    ),
  ) as { context: TextImportContext; expected: TextPreview[] };
  for (const [i, expected] of setup.expected.entries()) {
    const actual = await readTextMetadata(
      join(dir, i + ".txt"),
      setup.context,
      settings[i] ?? undefined,
    );
    assert.deepEqual(actual, expected, "sample " + i);
  }
});

test("streamed CSV preserves quoted fields, comments, CRLF and data across chunks", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-text-reader-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "rows.tsv");
  const long = "a".repeat(65532) + "🪐\n# quoted";
  await writeFile(
    file,
    '\ufefftags:a b\r\n#separator:tab\r\n\r\n"' +
      long +
      '"\t"said ""hi"""\r\n# skip\r\n" # literal"\t""\t\r\nb\nc\td\te\n',
  );
  const rows = [];
  for await (const row of iterateTextRows(file, 0)) rows.push(row);
  assert.deepEqual(rows, [[long, 'said "hi"'], [" # literal", "", ""], ["b"], ["c", "d", "e"]]);
  await writeFile(file, Buffer.concat([Buffer.from("a,b\n".repeat(30000)), Buffer.from([0xff])]));
  const context = {
    types: [{ id: 1, name: "Basic", fields: ["Front", "Back"] }],
    decks: [],
    defaultDeckId: 1,
    defaultTypeId: 1,
    duplicates: 0,
    scope: 0,
  };
  await assert.rejects(readTextMetadata(file, context), /encoding|encoded/i);
  await writeFile(file, "# header only\n");
  await assert.rejects(readTextMetadata(file, context), /empty/);
});
