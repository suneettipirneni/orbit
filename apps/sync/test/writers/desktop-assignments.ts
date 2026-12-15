// A callback can run after its enclosing function returns. Source order
// alone cannot tell which write reaches it, so collect every possible
// assignment before inspecting any call.
//
//   let run = fallback            declaration -> desktop-bindings
//   const save = () => run(sql)   call        -> desktop-target
//   if (ready) run = core.query   assignment  -> this index
//
// Use the compiler's symbol for a variable or object property. Two
// unrelated object literals can both name a callback "run".
import ts from "typescript";
import { assignmentSymbols, members, unwrap } from "./desktop-bindings.ts";

export function assignments(checker: ts.TypeChecker, file: ts.SourceFile) {
  const sources = new Map<ts.Symbol, ts.Expression[]>();
  function record(symbols: Iterable<ts.Symbol>, value: ts.Expression) {
    for (const symbol of symbols) {
      const values = sources.get(symbol);
      if (values) values.push(value);
      else sources.set(symbol, [value]);
    }
  }

  // Object.assign installs a callback on the destination, even if the
  // source property uses shorthand. Reflect.set can supply an explicit
  // receiver as its fourth argument. Neither call invokes the callback.
  function install(call: ts.CallExpression) {
    const fn = call.expression;
    if (!ts.isPropertyAccessExpression(fn) || !ts.isIdentifier(fn.expression)) return;
    const [target, ...args] = call.arguments;
    if (!target) return;
    if (fn.expression.text === "Reflect" && fn.name.text === "set") {
      const [key, value, receiver] = args;
      if (key && value) record(members(checker, receiver ?? target, key), value);
    }
    if (fn.expression.text !== "Object" || fn.name.text !== "assign") return;
    for (const arg of args) {
      const source = unwrap(arg);
      // An inferred object type retains its original property declarations
      // when a plugin passes a named options bag instead of a literal.
      const fields = ts.isObjectLiteralExpression(source)
        ? source.properties
        : checker
            .getTypeAtLocation(source)
            .getProperties()
            .map((member) => member.valueDeclaration);
      for (const field of fields) {
        if (!field) continue;
        if (ts.isShorthandPropertyAssignment(field)) {
          record(members(checker, target, field.name.text), field.name);
        } else if (ts.isPropertyAssignment(field)) {
          const key = ts.isComputedPropertyName(field.name)
            ? field.name.expression
            : field.name.text;
          record(members(checker, target, key), field.initializer);
        }
      }
    }
  }

  function visit(node: ts.Node) {
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (
        op === ts.SyntaxKind.EqualsToken ||
        op === ts.SyntaxKind.QuestionQuestionEqualsToken ||
        op === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
        op === ts.SyntaxKind.BarBarEqualsToken
      ) {
        record(assignmentSymbols(checker, unwrap(node.left)), node.right);
      }
    } else if (ts.isCallExpression(node)) {
      install(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return sources;
}
