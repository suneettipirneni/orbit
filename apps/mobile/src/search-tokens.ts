import { chipLabel, searchTerms } from "@orbit/contracts/search";

// UIKit places tokens before the editable text. Leave explicit logic and
// grouped searches intact so a native cut or delete cannot orphan an operator.
export function searchTokens(query: string, editing: boolean, changes = false) {
  const tokens: string[] = [];
  const labels: string[] = [];
  const terms = searchTerms(query);
  const compound = terms.some(
    (t) =>
      /^(or|and)$/i.test(query.slice(t.start, t.end)) ||
      query[t.start - 1] === "(" ||
      query[t.end] === ")",
  );
  let offset = 0;
  if (!compound) {
    for (const term of terms) {
      if (
        !term.key ||
        !term.closed ||
        term.valueStart >= term.end ||
        (editing && term.end === query.length) ||
        query.slice(offset, term.start).trim()
      )
        break;
      const { field, operator, value, negative } = chipLabel(query, term, changes);
      tokens.push(query.slice(term.start, term.end));
      labels.push(
        (negative ? "Not " : "") +
          field +
          (operator === "is" ? " · " : " " + operator + " ") +
          value,
      );
      offset = term.end;
      while (/\s/.test(query.charAt(offset))) offset++;
    }
  }
  return { tokens, labels, text: query.slice(offset) };
}
