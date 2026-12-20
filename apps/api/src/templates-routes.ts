import { isStockNoteType } from "@orbit/contracts";
import { catalogExamples } from "./type-catalog.ts";
import { readFieldTypes } from "@orbit/collection/field-types";
import { validFieldChange } from "./note-fields.ts";
import { validLayout, validPreview } from "./template-layout.ts";
import { oneOf, validId } from "./validation.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeTemplates(
  { call, reads, batch, openFrame }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "cloneType" && validId(input?.modelId) && typeof input.name === "string")
    return call(command, { modelId: input.modelId, name: input.name });
  if (
    command === "createStockType" &&
    isStockNoteType(input?.kind) &&
    typeof input.name === "string"
  )
    return call(command, { kind: input.kind, name: input.name });
  if (command === "typeCatalog")
    return reads.current(async (path) => catalogExamples(await batch.catalog(path), call), {
      includeRevision: true,
    });
  if (
    (command === "latexSettings" ||
      command === "previewDeleteType" ||
      command === "previewRestoreType") &&
    validId(input?.modelId)
  )
    return call(command, { modelId: input.modelId });
  if (
    command === "saveLatexSettings" &&
    validId(input?.modelId) &&
    typeof input.revision === "string" &&
    /^[a-f0-9]{64}$/.test(input.revision) &&
    typeof input.header === "string" &&
    typeof input.footer === "string" &&
    typeof input.svg === "boolean"
  )
    return call(command, {
      modelId: input.modelId,
      revision: input.revision,
      header: input.header,
      footer: input.footer,
      svg: input.svg,
    });
  if (command === "fieldTypes") return reads.current(readFieldTypes);
  if (command === "saveFields" && validFieldChange(input)) return call(command, input);
  if (
    command === "previewFace" &&
    validId(input?.cardId) &&
    oneOf(["question", "answer"], input.side) &&
    typeof input.typedAnswer === "string"
  )
    return call(command, {
      cardId: input.cardId,
      side: input.side,
      typedAnswer: input.typedAnswer,
      ...(input.includeAnswer === true && { includeAnswer: true }),
    });
  if (command === "templateFrame") return openFrame();
  if ((command === "templateLayout" || command === "fieldDefinition") && validId(input?.modelId)) {
    const { modelId } = input;
    return command === "fieldDefinition"
      ? reads.current((path) => batch.fieldDefinition(path, modelId))
      : reads.current((path) => batch.templateLayout(path, modelId));
  }
  if (command === "saveLayout" && validLayout(input)) return call(command, input);
  if (command === "previewLayout" && validPreview(input)) return call(command, input);
}
