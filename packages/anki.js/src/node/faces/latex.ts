import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { CoreCollection } from "@orbit/anki.js";
import type { Model } from "./context.ts";
import { encodeAttribute } from "../template/html.ts";

interface Formula {
  /** File name within the media collection. */
  filename: string;
  /** Expression to typeset without the surrounding preamble. */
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
// Anki expands [$] and [$$] into math wrappers. Only those and explicit
// math environments can be displayed without a full LaTeX document.
function mathJaxSource(body: string) {
  const source = body.trim();
  const env = /^\\begin\{(displaymath|math)\}([\s\S]+)\\end\{\1\}$/.exec(source);
  // The reviewer detects literal delimiters before parsing the HTML.
  if (env) {
    const body = encodeAttribute(env[2]!);
    return env[1] === "math" ? "\\(" + body + "\\)" : "\\[" + body + "\\]";
  }
  const inline = /^\$([^$]+)\$$/.exec(source);
  if (inline) return "\\(" + encodeAttribute(inline[1]!) + "\\)";
}

export function extractLatex(
  core: CoreCollection,
  model: Model,
  text: string,
  useMathJax: boolean,
) {
  const result = core.invoke<{ text: string; latex: Formula[] }>("ExtractLatex", {
    text,
    svg: model.latexsvg,
    expandClozes: false,
  });
  const missing = result.latex.filter(
    ({ filename }) => !existsSync(join(core.mediaDirectory, filename)),
  );
  const generate =
    missing.length > 0 &&
    core.invoke<{ val: boolean }>("GetConfigBool", { key: "RENDER_LATEX" }).val;
  if (!useMathJax || generate || !missing.length) return { text: result.text, missing, generate };

  // Keep cached images and never run a compiler when generation is disabled.
  const replacements = new Map<string, string>();
  for (const formula of missing) {
    const source = mathJaxSource(formula.latexBody);
    if (source) replacements.set(formula.filename, source);
  }
  const html = result.text.replace(
    /<img class=latex alt="[^"]*" src="(latex-[a-f0-9]+\.(?:png|svg))">/g,
    (image, filename) => replacements.get(filename) ?? image,
  );
  return { text: html, missing: missing.filter((f) => !replacements.has(f.filename)), generate };
}
export function renderLatex(core: CoreCollection, model: Model, text: string, useMathJax = false) {
  const result = extractLatex(core, model, text, useMathJax);
  if (!result.missing.length) return result.text;
  if (!result.generate) {
    return (
      result.text +
      core.invoke<{ val: string }>("TranslateString", { moduleIndex: 26, messageIndex: 35 }).val
    );
  }
  return (
    result.text +
    result.missing
      .map((formula) => buildImage(core, model, formula))
      .filter(Boolean)
      .join("\n")
  );
}
