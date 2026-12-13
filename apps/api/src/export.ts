import { exportFormats, exportOptions, type ExportRequest } from "@orbit/contracts";

export function validExport(input: unknown): input is ExportRequest {
  if (!input || typeof input !== "object") return false;
  const args = input as Partial<ExportRequest>;
  return (
    typeof args.profile === "string" &&
    args.profile.length > 0 &&
    exportFormats.some((format) => format === args.format) &&
    (args.format !== "ankipatch" ||
      (args.selection?.mode === "cards" &&
        (!args.patch ||
          (typeof args.patch.name === "string" &&
            args.patch.name.length <= 180 &&
            typeof args.patch.exact === "boolean" &&
            typeof args.patch.collectionId === "string")))) &&
    (args.deckId === undefined ||
      (args.format !== "colpkg" && Number.isSafeInteger(args.deckId) && args.deckId! > 0)) &&
    (args.selection === undefined ||
      (args.selection !== null &&
        args.deckId === undefined &&
        args.format !== "colpkg" &&
        (args.selection.mode === "cards" || args.selection.mode === "notes") &&
        Array.isArray(args.selection.ids) &&
        args.selection.ids.length > 0 &&
        args.selection.ids.every((id) => Number.isSafeInteger(id) && id > 0))) &&
    Array.isArray(args.include) &&
    args.include.length <= exportOptions.length &&
    args.include.every((key) => exportOptions.includes(key))
  );
}
