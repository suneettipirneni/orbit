import { validImportOptions, validImportToken } from "./text-import.ts";
import { validExport } from "./export.ts";
import { oneOf, safeInteger } from "./validation.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeTransfer(
  { desktop, imports, saveExport }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (!desktop) return;
  if (
    command === "importRows" &&
    validImportToken(input?.token) &&
    typeof input.group === "string" &&
    safeInteger(input.offset) &&
    input.offset >= 0
  )
    return imports.rows({
      token: input.token,
      group: input.group,
      offset: input.offset,
    });
  if (command === "chooseImport") return imports.choose();
  if (validImportToken(input?.token) && command === "discardImport")
    return imports.discard(input.token);
  if (
    validImportToken(input?.token) &&
    command === "parseImport" &&
    oneOf([0, 1, 2, 3, 4, 5], input.delimiter)
  )
    return imports.parse(input.token, input.delimiter);
  if (
    validImportToken(input?.token) &&
    command === "commitImport" &&
    validImportOptions(input.options)
  )
    return imports.commit(input.token, input.options);
  if (command === "exportFile" && validExport(input)) return saveExport(input);
}
