// An alias changes the spelling at the call site, but the checker still
// knows which function supplied its signature.
//
//   const { query: run } = core
//   run("UPDATE ...") -> signature -> anki-core/src/index.ts -> query
//
// Keep the spelling check too. A mock, a union or a wrapper with its own
// interface can lose the original declaration. This inventory prompts a
// review. The row and relay tests establish whether a write actually syncs.

import ts from "typescript";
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

function bridge(checker: ts.TypeChecker, call: ts.CallExpression) {
  const declaration = checker.getResolvedSignature(call)?.declaration;
  if (
    declaration &&
    "name" in declaration &&
    declaration.getSourceFile().fileName.endsWith("/anki-core/src/index.ts")
  )
    return declaration.name?.getText();
  const target = call.expression;
  if (ts.isPropertyAccessExpression(target)) return target.name.text;
  if (ts.isElementAccessExpression(target) && ts.isStringLiteralLike(target.argumentExpression))
    return target.argumentExpression.text;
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
    const record = (call: string) => sites.push(label + " " + call);
    function visit(node: ts.Node) {
      if (ts.isNewExpression(node)) {
        const constructor = checker.getResolvedSignature(node)?.declaration;
        const name =
          constructor && ts.isConstructorDeclaration(constructor)
            ? constructor.parent.name?.text
            : node.expression.getText();
        if (name === "DatabaseSync" && !readOnly(node.arguments?.[1]))
          record("open " + node.arguments?.[0]?.getText());
      }
      if (ts.isCallExpression(node) && node.arguments.length) {
        const op = bridge(checker, node);
        const arg = node.arguments[0];
        const text = () => arg.getText().replace(/\s+/g, " ");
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
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  return sites.sort();
}
