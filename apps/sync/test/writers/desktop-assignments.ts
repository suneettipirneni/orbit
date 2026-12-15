// A callback can run after its enclosing function returns. Source order
// alone cannot tell which write reaches it, so collect every possible
// assignment before inspecting any call.
//
//   let run = fallback            declaration -> desktop-bindings
//   const save = () => run(sql)   call        -> desktop-target
//   if (ready) run = core.query   assignment  -> this index
//
// Use the compiler's symbol for a lexical binding. Two adapters can
// both name their callback "run" without sharing any behavior. Object
// mutations and values supplied by external callers still need review.
import ts from "typescript";
import { unwrap } from "./desktop-bindings.ts";

export function assignments(checker: ts.TypeChecker, file: ts.SourceFile) {
  const sources = new Map<ts.Symbol, ts.Expression[]>();
  function visit(node: ts.Node) {
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (
        op === ts.SyntaxKind.EqualsToken ||
        op === ts.SyntaxKind.QuestionQuestionEqualsToken ||
        op === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
        op === ts.SyntaxKind.BarBarEqualsToken
      ) {
        const left = unwrap(node.left);
        const symbol = ts.isIdentifier(left) && checker.getSymbolAtLocation(left);
        if (symbol) {
          const values = sources.get(symbol);
          if (values) values.push(node.right);
          else sources.set(symbol, [node.right]);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return sources;
}
