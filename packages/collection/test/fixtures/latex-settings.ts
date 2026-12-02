import { openCollection } from "@orbit/anki-core";

export function createFormulaProfile(path: string) {
  using core = openCollection(path, { create: true });
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const source = "[$]x^2[/$]";
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = [source, "x squared"];
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
  core.invoke("SetConfigBool", { key: "RENDER_LATEX", value: false });
  const files = [false, true].map((svg) => {
    const { latex } = core.invoke<{ latex: { filename: string }[] }>("ExtractLatex", {
      text: source,
      svg,
    });
    const filename = latex[0].filename;
    const data = svg
      ? Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24"><text x="2" y="20">x²</text></svg>',
        ).toString("base64")
      : "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQaQAAAAASUVORK5CYII=";
    core.invoke("AddMediaFile", { desiredName: filename, data });
    return filename;
  });
  return {
    modelId: Number(ntid),
    cardId: Number(core.query("SELECT id FROM cards WHERE nid=?", [noteId])[0][0]),
    png: files[0],
    svg: files[1],
  };
}

export function storedFormulaSettings(path: string, ntid: number) {
  using core = openCollection(path);
  const { json } = core.invoke<{ json: string }>("GetNotetypeLegacy", { ntid });
  return JSON.parse(Buffer.from(json, "base64").toString("utf8")) as {
    latexPre: string;
    latexPost: string;
    latexsvg: boolean;
  };
}
