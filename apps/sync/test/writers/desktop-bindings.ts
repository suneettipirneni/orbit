// Follow one link in a chain of aliases. A string identifies a method,
// an expression leads to another binding, and a computed key requires
// manual review because we cannot know its value until runtime.
import ts from "typescript";

// Keep the original spelling fallback for wrappers whose implementation
// is external to this program. An opaque adapter.query(sql) still needs
// review even if its initializer only names an untyped parameter.
const operations = new Set([
  "DatabaseSync",
  "query",
  "dbCommand",
  "invoke",
  "invokeAsync",
  "invokeRaw",
]);

export function unwrap(value: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(value) ||
    ts.isAsExpression(value) ||
    ts.isTypeAssertionExpression(value) ||
    ts.isNonNullExpression(value) ||
    ts.isSatisfiesExpression(value)
  )
    value = value.expression;
  return value;
}

// For an unresolved subscript the receiver can still identify the
// bridge. Restrict this check to properties declared by anki-core so
// indexing an unrelated table of UI callbacks stays out of the report.
function nativeReceiver(checker: ts.TypeChecker, receiver: ts.Expression) {
  const type = checker.getTypeAtLocation(unwrap(receiver));
  return type
    .getProperties()
    .some(
      (member) =>
        operations.has(member.name) &&
        member.declarations?.some((decl) =>
          decl.getSourceFile().fileName.endsWith("/anki-core/src/index.ts"),
        ),
    );
}

function property(checker: ts.TypeChecker, value: ts.Expression) {
  if (ts.isPropertyAccessExpression(value)) return value.name.text;
  if (!ts.isElementAccessExpression(value)) return;
  const key = checker.getTypeAtLocation(value.argumentExpression);
  if (key.isStringLiteral()) return key.value;
}

// Index writes and reads by the same symbol. A bracket access can have
// no symbol of its own, but its receiver still knows the named member.
// Shared interface declarations can conservatively flag several instances.
export function* members(
  checker: ts.TypeChecker,
  target: ts.Expression,
  key: ts.Expression | string,
) {
  const receiver = checker.getTypeAtLocation(target);
  if (typeof key === "string") {
    const member = receiver.getProperty(key);
    if (member) yield member;
    return;
  }
  // Use a direct lookup for literal keys, the common case. Otherwise
  // ask TypeScript which named slots are possible. A string can reach
  // all of them, while `save${string}` can reach saveNote but not cancel.
  const type = checker.getTypeAtLocation(key);
  if (type.isStringLiteral()) {
    const member = receiver.getProperty(type.value);
    if (member) yield member;
    return;
  }
  for (const member of receiver.getProperties()) {
    if (checker.isTypeAssignableTo(checker.getStringLiteralType(member.name), type)) yield member;
  }
}

export function* assignmentSymbols(checker: ts.TypeChecker, value: ts.Expression) {
  if (ts.isIdentifier(value)) {
    const symbol = checker.getSymbolAtLocation(value);
    if (symbol) yield symbol;
  } else if (ts.isPropertyAccessExpression(value)) {
    yield* members(checker, value.expression, value.name.text);
  } else if (ts.isElementAccessExpression(value)) {
    yield* members(checker, value.expression, value.argumentExpression);
  }
}

// For a renamed destructured property, follow the source object too.
// In "const { raw } = commands", raw may itself be an alias stored
// on the object. For a native method the property name is sufficient.
function binding(checker: ts.TypeChecker, item: ts.BindingElement) {
  const key = item.propertyName ?? item.name;
  if (!ts.isIdentifier(key) && !ts.isStringLiteralLike(key)) return;
  if (operations.has(key.text)) return key.text;
  const source = item.parent.parent;
  if (!ts.isVariableDeclaration(source) || !source.initializer) return;
  const type = checker.getTypeAtLocation(source.initializer);
  const member = type.getProperty(key.text)?.valueDeclaration;
  if (member && ts.isShorthandPropertyAssignment(member)) return member.name;
  return member && ts.isPropertyAssignment(member) ? member.initializer : key.text;
}

export function origin(checker: ts.TypeChecker, value: ts.Expression) {
  if (ts.isIdentifier(value) && value.text === "DatabaseSync") return value.text;
  const name = property(checker, value);
  if (!name && ts.isElementAccessExpression(value) && nativeReceiver(checker, value.expression))
    return { computed: value.argumentExpression };
  if (name && operations.has(name)) return name;
  let symbol = checker.getSymbolAtLocation(value);
  if (symbol?.valueDeclaration && ts.isShorthandPropertyAssignment(symbol.valueDeclaration))
    symbol = checker.getShorthandAssignmentValueSymbol(symbol.valueDeclaration);
  const source = symbol?.valueDeclaration;
  if (source && (ts.isVariableDeclaration(source) || ts.isPropertyAssignment(source)))
    return source.initializer ?? name;
  if (source && ts.isBindingElement(source)) return binding(checker, source);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
    const imported = checker.getAliasedSymbol(symbol);
    if (imported.name === "DatabaseSync") return imported.name;
  }
  return name;
}
