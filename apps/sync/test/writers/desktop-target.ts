// The type checker normally knows the original bridge method. Assigning
// it to a broader function type can discard that information:
//
//   const run: Dispatch = core.invoke
//   run.call(core, method) -> Dispatch.call  (signature lost)
//                          -> run -> core.invoke  (source still present)
//
// Follow symbols, never matching local variable names across scopes.
// This is a review aid. It reads syntax and never executes an adapter.
import ts from "typescript";

import { origin, unwrap } from "./desktop-bindings.ts";

type Target = { name: string | ts.Expression; args: readonly ts.Expression[] };

// An array passed to apply/construct represents the argument list. If
// we only see a variable, keep that variable in the inventory for review.
function unpack(list?: ts.Expression): readonly ts.Expression[] {
  if (!list) return [];
  const value = unwrap(list);
  return ts.isArrayLiteralExpression(value) ? value.elements : [list];
}

export function* desktopTargets(
  checker: ts.TypeChecker,
  call: ts.CallExpression | ts.NewExpression,
  assignments: ReadonlyMap<ts.Symbol, readonly ts.Expression[]>,
): Generator<Target> {
  const declaration = checker.getResolvedSignature(call)?.declaration;
  let args: readonly ts.Expression[] = call.arguments ?? [];
  // Signature resolution supplies one target. A compatible callback
  // assigned later can still bind a different SQL statement. Inspect
  // the source too and let the caller deduplicate each call site.
  if (declaration && ts.isConstructorDeclaration(declaration) && declaration.parent.name)
    yield { name: declaration.parent.name.text, args };
  if (
    declaration &&
    "name" in declaration &&
    declaration.name &&
    declaration.getSourceFile().fileName.endsWith("/anki-core/src/index.ts")
  )
    yield { name: declaration.name.getText(), args };

  let value = unwrap(call.expression);
  // Reflect.apply(fn, receiver, args) and fn.apply(receiver, args)
  // both dispatch fn. Never treat the receiver as the command or SQL.
  if (ts.isPropertyAccessExpression(value)) {
    if (
      ts.isIdentifier(value.expression) &&
      value.expression.text === "Reflect" &&
      (value.name.text === "apply" || value.name.text === "construct") &&
      args[0]
    ) {
      const fn = args[0];
      args = unpack(args[value.name.text === "apply" ? 2 : 1]);
      value = unwrap(fn);
    } else if (value.name.text === "call") {
      args = args.slice(1);
      value = unwrap(value.expression);
    } else if (value.name.text === "apply") {
      args = unpack(args[1]);
      value = unwrap(value.expression);
    }
  }

  yield* resolve(value, args, new Set());

  // Each alternative has its own bound arguments. A cycle such as
  // a = b; b = a must stop only that path. The other branch may
  // still supply a native operation with an entirely different SQL
  // statement already bound to its first argument.
  function* resolve(
    value: ts.Expression,
    args: readonly ts.Expression[],
    path: Set<ts.Node>,
  ): Generator<Target> {
    if (path.has(value)) return;
    path.add(value);
    if (ts.isIdentifier(value)) {
      const symbol = checker.getSymbolAtLocation(value);
      if (symbol) {
        for (const assigned of assignments.get(symbol) ?? [])
          yield* resolve(unwrap(assigned), args, path);
      }
    }
    if (ts.isConditionalExpression(value)) {
      yield* resolve(unwrap(value.whenTrue), args, path);
      yield* resolve(unwrap(value.whenFalse), args, path);
    } else if (
      ts.isCallExpression(value) &&
      ts.isPropertyAccessExpression(value.expression) &&
      value.expression.name.text === "bind"
    ) {
      yield* resolve(
        unwrap(value.expression.expression),
        [...value.arguments.slice(1), ...args],
        path,
      );
    } else {
      const next = origin(checker, value);
      if (typeof next === "string") yield { name: next, args };
      else if (next && "computed" in next) yield { name: next.computed, args };
      else if (next) yield* resolve(unwrap(next), args, path);
    }
    path.delete(value);
  }
}
