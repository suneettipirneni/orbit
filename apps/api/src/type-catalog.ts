import type { CatalogSource } from "@orbit/collection/type-catalog";
import type { Call } from "@orbit/contracts";

export async function catalogExamples(source: CatalogSource, call: Call) {
  const { types, samples } = source;
  if (!samples.length) return types;
  // The owner renders only actual cards so installed filters, typed answers and AV survive.
  const faces = await call("catalogSampleFaces", {
    cardIds: samples.map((sample) => sample.cardId),
  });
  if (faces.length !== samples.length)
    throw Error("The note type samples changed. Reopen the library.");
  const byId = new Map(types.map((type) => [type.id, type]));
  for (const [i, { modelId, ordinal, cardId }] of samples.entries()) {
    Object.assign(byId.get(modelId)!.templates[ordinal], faces[i], {
      sample: true,
      sampleCardId: cardId,
    });
  }
  return types;
}
