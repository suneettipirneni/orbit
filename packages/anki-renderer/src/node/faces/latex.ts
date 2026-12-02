import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { CoreCollection } from "@orbit/anki-core";
import type { Model } from "./context.ts";

interface Formula {
  filename: string;
  latexBody: string;
}
function buildImage(core: CoreCollection, model: Model, formula: Formula) {
  const directory = mkdtempSync(join(tmpdir(), "orbit-latex-"));
  const output = model.latexsvg ? "tmp.svg" : "tmp.png";
  const commands = [
    ["latex", "-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "tmp.tex"],
    model.latexsvg
      ? ["dvisvgm", "--no-fonts", "--exact", "--no-specials=ps", "-Z", "2", "tmp.dvi", "-o", output]
      : [
          "dvipng",
          "--nogs",
          "-bg",
          "Transparent",
          "-D",
          "200",
          "-T",
          "tight",
          "tmp.dvi",
          "-o",
          output,
        ],
  ];
  try {
    writeFileSync(
      join(directory, "tmp.tex"),
      [model.latexPre, formula.latexBody, model.latexPost].join("\n"),
    );
    const path =
      process.platform === "darwin"
        ? [process.env.PATH, "/Library/TeX/texbin"].join(delimiter)
        : process.env.PATH;
    for (const [command, ...args] of commands) {
      const proc = spawnSync(command!, args, {
        cwd: directory,
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 256 * 1024,
        env: { ...process.env, PATH: path, openin_any: "p", openout_any: "p", shell_escape: "f" },
      });
      if (proc.status !== 0) {
        const error = core.invoke<{ val: string }>("TranslateString", {
          moduleIndex: 22,
          messageIndex: 0,
          args: { val: { str: command } },
        }).val;
        const hint = core.invoke<{ val: string }>("TranslateString", {
          moduleIndex: 22,
          messageIndex: 4,
        }).val;
        const details = (proc.stderr || proc.stdout || hint)
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
        return `<p>${error}</p><small><pre>${details}</pre></small>`;
      }
    }
    core.invoke("AddMediaFile", {
      desiredName: formula.filename,
      data: readFileSync(join(directory, output)).toString("base64"),
    });
    return "";
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
export function renderLatex(core: CoreCollection, model: Model, text: string) {
  const result = core.invoke<{ text: string; latex: Formula[] }>("ExtractLatex", {
    text,
    svg: model.latexsvg,
    expandClozes: false,
  });
  const missing = result.latex.filter(
    ({ filename }) => !existsSync(join(core.mediaDirectory, filename)),
  );
  if (!missing.length) return result.text;
  if (!core.invoke<{ val: boolean }>("GetConfigBool", { key: "RENDER_LATEX" }).val) {
    return (
      result.text +
      core.invoke<{ val: string }>("TranslateString", { moduleIndex: 26, messageIndex: 35 }).val
    );
  }
  return (
    result.text +
    missing
      .map((formula) => buildImage(core, model, formula))
      .filter(Boolean)
      .join("\n")
  );
}
