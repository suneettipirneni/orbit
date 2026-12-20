import { withHandlers } from "./command-handlers.ts";
import { dirname, join } from "node:path";
import { openAnkiImportLog } from "@orbit/anki-renderer/node";
import type { Call, Commands } from "@orbit/contracts";
import { transferTicket, transferPrompts } from "./transfer-prompts.ts";

type Prepared = Commands["importPreparedFile"]["input"];

export function transferSession(service: Call, changed: () => void) {
  const prompts = transferPrompts(changed);
  let receipt: { token: string; log: Awaited<ReturnType<typeof openAnkiImportLog>> } | undefined;
  let active: Promise<unknown> | undefined;
  let generation = 0;
  function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (active) return Promise.reject(Error("A file transfer is already running."));
    const result = operation().finally(() => {
      prompts.clear();
      active = undefined;
    });
    active = result;
    return result;
  }

  function confirm({ profile, collectionId, ...prompt }: Commands["confirmTransfer"]["input"]) {
    return exclusive(async () => {
      const version = generation;
      const identity = { profile, collectionId };
      await service("verifyImportCollection", identity);
      if (version !== generation) return false;
      const answer = await prompts.ask(prompt);
      if (!answer?.accepted || version !== generation) return false;
      await service("verifyImportCollection", identity);
      return version === generation;
    });
  }

  async function run(input: Prepared) {
    const version = generation;
    const answer = await prompts.ask({
      title: input.kind === "deck" ? "Import deck package" : "Import Mnemosyne database",
      message: input.filename,
      action: "Import",
      importCounts: input.counts,
      ...(input.kind === "deck"
        ? { packageOptions: input.packageOptions }
        : { destinationDeck: input.destinationDeck }),
    });
    if (!answer?.accepted || version !== generation) return null;
    const logPath = join(dirname(input.path), "import-result.pb");
    await service("commitPreparedFile", { ...input, options: answer.options, logPath });
    if (version !== generation) return null;
    const log = await openAnkiImportLog(logPath).catch((error) => {
      throw Error(
        "Import completed. Its results could not be read. " +
          (error instanceof Error ? error.message : ""),
      );
    });
    try {
      if (version !== generation) return null;
      const token = transferTicket();
      receipt = { token, log };
      await prompts.ask({
        title: "Import complete",
        message: input.filename,
        action: null,
        importResult: { summary: log.report, token },
      });
    } finally {
      receipt = undefined;
      await log.close();
    }
    return null;
  }

  const call = withHandlers(service, {
    importPreparedFile: (input) => exclusive(() => run(input)),
    async workspacePrompt() {
      return (await service("workspacePrompt", {})) ?? prompts.current;
    },
    async answerWorkspacePrompt(input) {
      if (input.ticket !== prompts.current?.ticket) return service("answerWorkspacePrompt", input);
      // A collection prompt can arrive while our import dialog is open.
      if (await service("workspacePrompt", {}))
        throw Error("Another workspace action needs attention first.");
      prompts.answer(input);
      return null;
    },
    async importRows(input) {
      if (!receipt || receipt.token !== input.token) return service("importRows", input);
      const current = receipt;
      const rows = await current.log.rows(input.group, input.offset);
      if (receipt !== current) throw Error("These import results expired.");
      return rows;
    },
  });
  function invalidate() {
    generation++;
    receipt = undefined;
    prompts.clear();
  }
  return {
    call,
    confirm,
    invalidate,
    async close() {
      invalidate();
      await active?.catch(() => {});
    },
  };
}
