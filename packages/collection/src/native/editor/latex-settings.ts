import type { CoreCollection } from "@orbit/anki-core";
import type { LatexSettings } from "@orbit/contracts";
import { modelFor, modelRevision, requireRevision, updateModel } from "./model.ts";

export function latexSettings(core: CoreCollection, modelId: number): LatexSettings {
  const { config } = modelFor(core, modelId);
  return {
    modelId,
    revision: modelRevision(core, modelId),
    header: config.latexPre ?? "",
    footer: config.latexPost ?? "",
    svg: config.latexSvg ?? false,
  };
}

export function saveLatexSettings(core: CoreCollection, input: LatexSettings) {
  const model = modelFor(core, input.modelId);
  const { header, footer, svg } = input;
  if (
    (model.config.latexPre ?? "") === header &&
    (model.config.latexPost ?? "") === footer &&
    (model.config.latexSvg ?? false) === svg
  )
    return;
  requireRevision(
    core,
    input.modelId,
    input.revision,
    "This note type changed. Reopen LaTeX settings to load its current values.",
  );
  Object.assign(model.config, { latexPre: header, latexPost: footer, latexSvg: svg });
  updateModel(core, model);
}
