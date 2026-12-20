import { FluentBundle, FluentNumber, FluentResource, type FluentVariable } from "@fluent/bundle";

import catalogs from "./card-template-catalogs.json" with { type: "json" };

const help = "https://docs.ankiweb.net/templates/errors.html#";
const prefix = "card-template-rendering-";

export class UnsupportedExportRenderError extends Error {
  override name = "UnsupportedExportRenderError";
}

export type ExportRenderDiagnostics = (
  key: string,
  args?: Record<string, FluentVariable>,
) => string;

export function createExportRenderDiagnostics(input: {
  langs: string[];
  resources: string[];
}): ExportRenderDiagnostics {
  const bundles = input.resources.map((resource, index) => {
    const bundle = new FluentBundle(input.langs[index] ?? "en-US");
    bundle.addResource(new FluentResource(resource));
    return bundle;
  });
  return (key, args) => {
    for (const bundle of bundles) {
      const pattern = bundle.getMessage(prefix + key)?.value;
      if (pattern == null) continue;
      const errors: Error[] = [];
      const text = bundle.formatPattern(pattern, args, errors);
      if (!errors.length) return text;
    }
    throw new UnsupportedExportRenderError(
      "The active Anki language is missing a template diagnostic: " + key,
    );
  };
}

const english = createExportRenderDiagnostics({ langs: ["en-US"], resources: [catalogs.en] });

export function localizedExportDiagnostics(language: string): ExportRenderDiagnostics {
  const tag = language.replaceAll("_", "-");
  let region: string | undefined;
  try {
    region = new Intl.Locale(tag).region;
  } catch {
    return english;
  }
  // Anki uses the original language subtag, including "tl", and maps these regions explicitly.
  let key = tag.split("-")[0].toLowerCase();
  if (key === "en" && (region === "GB" || region === "AU")) key = "en-GB";
  if (key === "zh" && (region === "TW" || region === "HK")) key = "zh-TW";
  if (key === "pt" && region === "PT") key = "pt-PT";
  if (key === "en" || !Object.hasOwn(catalogs, key)) return english;
  return createExportRenderDiagnostics({
    langs: [tag, "en-US"],
    resources: [catalogs[key as keyof typeof catalogs], catalogs.en],
  });
}

function link(fragment: string, tr: ExportRenderDiagnostics) {
  return "<a href='" + help + fragment + "'>" + tr("more-info") + "</a>";
}

export type TemplateProblem =
  | { kind: "missing"; name: string; reference: string }
  | { kind: "not-closed"; name: string }
  | { kind: "not-open"; name: string; expected?: string };

export class TemplateSyntaxError extends Error {
  readonly problem: TemplateProblem;
  constructor(problem: TemplateProblem) {
    super(problem.kind);
    this.problem = problem;
  }
}

function problemText(problem: TemplateProblem, tr: ExportRenderDiagnostics) {
  const handle = (value: string) => "{{" + value + "}}";
  switch (problem.kind) {
    case "missing":
      return tr("no-such-field", { found: handle(problem.reference), field: problem.name });
    case "not-closed":
      return tr("conditional-not-closed", { missing: handle("/" + problem.name) });
    case "not-open": {
      const found = handle("/" + problem.name);
      return problem.expected === undefined
        ? tr("conditional-not-open", {
            found,
            missing1: handle("#" + problem.name),
            missing2: handle("^" + problem.name),
          })
        : tr("wrong-conditional-closed", { found, expected: handle("/" + problem.expected) });
    }
  }
}

export function templateError(
  problem: TemplateProblem,
  question: boolean,
  language: string,
  diagnostics?: ExportRenderDiagnostics,
) {
  const tr = diagnostics ?? localizedExportDiagnostics(language);
  const escaped = problemText(problem, tr)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
  return Error(
    tr(question ? "front-side-problem" : "back-side-problem") +
      "<br>" +
      escaped +
      "<br>" +
      link("template-syntax-error", tr),
  );
}

export function blankFront(
  missingCloze: number | null,
  language: string,
  diagnostics?: ExportRenderDiagnostics,
) {
  const tr = diagnostics ?? localizedExportDiagnostics(language);
  // Anki uses ungrouped ASCII integers in its Fluent number formatting.
  const message =
    missingCloze === null
      ? tr("empty-front")
      : tr("missing-cloze", {
          number: new FluentNumber(missingCloze, { useGrouping: false, numberingSystem: "latn" }),
        });
  const fragment =
    missingCloze === null ? "front-of-card-is-blank" : "no-cloze-filter-on-cloze-note-type";
  return "<div>" + message + "<br>" + link(fragment, tr) + "</div>";
}
