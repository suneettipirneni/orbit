import { useButtonAction } from "@orbit/react-hooks";
import { useEffect, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";
import { DeckPackageFields } from "../text-import/deck-package-fields";
import { ImportResults } from "../text-import/import-results";
import { ImportCounts } from "../text-import/import-counts";
import { ErrorDetails } from "./error-details";
import { DesktopMessage } from "./desktop-message";
import { SyncTransferDialog } from "../sync/sync-transfer-dialog";
import { FullSyncDialog } from "../sync/full-sync-dialog";

type Prompt = Commands["workspacePrompt"]["output"];
type Notice = { title: string; message: string };

function useDesktopPrompts() {
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  useEffect(() => {
    let generation = 0;
    function refresh() {
      const current = ++generation;
      void request("workspacePrompt", {}).then(
        (next) => {
          if (generation === current) setPrompt(next);
        },
        () => {},
      );
    }
    function notice(event: Event) {
      const detail = (event as CustomEvent<Notice>).detail;
      if (detail && typeof detail.title === "string" && typeof detail.message === "string")
        setNotices((list) => [...list, detail]);
    }
    window.addEventListener("orbit:promptChanged", refresh);
    window.addEventListener("orbit:notice", notice);
    refresh();
    return () => {
      generation++;
      window.removeEventListener("orbit:promptChanged", refresh);
      window.removeEventListener("orbit:notice", notice);
    };
  }, []);
  return { prompt, notices, dismissNotice: () => setNotices((list) => list.slice(1)) };
}

function Confirmation({ prompt }: { prompt: NonNullable<Prompt> }) {
  const [options, setOptions] = useState(prompt.packageOptions);
  const { pending: busy, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  function answer(accepted: boolean) {
    return execute(async (signal) => {
      try {
        await request(
          "answerWorkspacePrompt",
          {
            ticket: prompt.ticket,
            accepted,
            options: accepted ? options : undefined,
          },
          signal,
        );
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not send your response.");
      }
    });
  }
  return (
    <DesktopMessage
      {...prompt}
      action={prompt.working ? "Importing…" : prompt.action}
      answer={answer}
      busy={busy || prompt.working}
      error={error}
    >
      {prompt.diagnostics && <ErrorDetails message={prompt.diagnostics} />}
      {prompt.destinationDeck && (
        <p className="text-control text-muted-foreground">
          Import into{" "}
          <strong className="font-medium text-foreground">{prompt.destinationDeck}</strong>
        </p>
      )}
      {prompt.importCounts && <ImportCounts counts={prompt.importCounts} />}
      {options && (
        <DeckPackageFields
          options={options}
          change={setOptions}
          disabled={busy || !!prompt.working}
        />
      )}
      {prompt.importResult && (
        <div className="max-h-[50vh] overflow-auto">
          <ImportResults result={prompt.importResult.summary} token={prompt.importResult.token} />
        </div>
      )}
    </DesktopMessage>
  );
}

export function DesktopPrompts() {
  const { prompt, notices, dismissNotice } = useDesktopPrompts();
  if (prompt?.transfer)
    return <SyncTransferDialog key={prompt.ticket} {...prompt} transfer={prompt.transfer} />;
  if (prompt?.fullSync)
    return (
      <FullSyncDialog
        key={prompt.ticket}
        ticket={prompt.ticket}
        message={prompt.message}
        fullSync={prompt.fullSync}
      />
    );
  if (prompt) return <Confirmation key={prompt.ticket} prompt={prompt} />;
  return notices[0] ? <DesktopMessage {...notices[0]} answer={dismissNotice} /> : null;
}
