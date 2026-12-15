// Resolve the JavaScript dispatch separately from the review policy.
// A site is a prompt to inspect the operation. Only tests comparing
// committed rows with relay replay can prove that the edit syncs.

import ts from "typescript";
import { assignments } from "./desktop-assignments.ts";
import { desktopTargets } from "./desktop-target.ts";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

export const desktopRoots = [
  "packages/collection",
  "packages/anki-renderer",
  "packages/anki-core",
  "apps/api",
  "apps/desktop",
];

function sources() {
  const files = new Map<string, string>();
  for (const folder of desktopRoots) {
    const dir = join(root, folder, "src");
    for (const path of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (/\.tsx?$/.test(path)) files.set(join(dir, path), folder.split("/")[1] + "/" + path);
    }
  }
  return files;
}

// A spread or computed key after readOnly can silently turn writes back
// on. Only skip the handle if the final setting is visibly true.
function readOnly(options?: ts.Expression) {
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  for (const field of [...options.properties].reverse()) {
    if (ts.isSpreadAssignment(field) || ts.isComputedPropertyName(field.name)) return false;
    if (field.name.text === "readOnly")
      return ts.isPropertyAssignment(field) && field.initializer.kind === ts.SyntaxKind.TrueKeyword;
  }
  return false;
}

export function desktopSites(files = sources()) {
  const config = ts.readConfigFile(join(root, "tsconfig.base.json"), ts.sys.readFile);
  const { options } = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, root);
  const program = ts.createProgram([...files.keys()], options);
  const checker = program.getTypeChecker();
  const sites: string[] = [];
  for (const [path, label] of files) {
    const file = program.getSourceFile(path);
    if (!file) throw Error("Missing writer source " + path);
    const writes = assignments(checker, file);
    // Multiple paths to the same operation at one call count once.
    // Identical calls on different lines remain separate review sites.
    const operations = new Set<string>();
    const record = (call: string) => operations.add(label + " " + call);
    function visit(node: ts.Node) {
      if (ts.isNewExpression(node) || ts.isCallExpression(node)) {
        for (const target of desktopTargets(checker, node, writes))
          inspect(target.name, target.args);
        sites.push(...operations);
        operations.clear();
      }
      ts.forEachChild(node, visit);
    }
    function inspect(op: string | ts.Expression, args: readonly ts.Expression[]) {
      if (op === "DatabaseSync" && !readOnly(args[1])) record("open " + args[0]?.getText());
      const arg = args[0];
      if (!arg) return;
      const text = () => arg.getText().replace(/\s+/g, " ");
      if (typeof op !== "string") {
        record("computed " + op.getText() + " " + text());
        return;
      }
      if (op === "query") {
        const sql = text();
        if (!/^["'`]\s*select\b/i.test(sql))
          record("query " + sql.replace(/^["'`]\s*/, "").split(/\W/)[0]);
      }
      if (op === "dbCommand") record(op);
      if (
        op === "invokeRaw" ||
        ((op === "invoke" || op === "invokeAsync") && !ts.isStringLiteralLike(arg))
      )
        record(op + " " + text());
    }
    visit(file);
  }
  return sites.sort();
}
