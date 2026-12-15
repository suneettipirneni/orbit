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

export function desktopTarget(
  checker: ts.TypeChecker,
  call: ts.CallExpression | ts.NewExpression,
): Target | undefined {
  const declaration = checker.getResolvedSignature(call)?.declaration;
  let args: readonly ts.Expression[] = call.arguments ?? [];
  if (declaration && ts.isConstructorDeclaration(declaration) && declaration.parent.name)
    return { name: declaration.parent.name.text, args };
  if (
    declaration &&
    "name" in declaration &&
    declaration.name &&
    declaration.getSourceFile().fileName.endsWith("/anki-core/src/index.ts")
  )
    return { name: declaration.name.getText(), args };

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

  // A binding can itself be bound again. Prepend earlier arguments as
  // we walk backwards. Count the eventual invocation, not the bind.
  const seen = new Set<ts.Node>();
  while (!seen.has(value)) {
    seen.add(value);
    if (
      ts.isCallExpression(value) &&
      ts.isPropertyAccessExpression(value.expression) &&
      value.expression.name.text === "bind"
    ) {
      args = [...value.arguments.slice(1), ...args];
      value = unwrap(value.expression.expression);
      continue;
    }
    const next = origin(checker, value);
    if (typeof next === "string") return { name: next, args };
    if (!next) return;
    if ("computed" in next) return { name: next.computed, args };
    value = unwrap(next);
  }
}
