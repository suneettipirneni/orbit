import type { WorkspacePrompt } from "@orbit/contracts";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { useState } from "react";
import { useRefreshRevision } from "../../lib/use-refresh-revision";
import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { request } from "../../lib/api";
import { DeckPackageFields } from "../text-import/deck-package-fields";
import { ImportResults } from "../text-import/import-results";
import { ImportCounts } from "../text-import/import-counts";
import { ErrorDetails } from "./error-details";
import { DesktopMessage } from "./desktop-message";
import { SyncTransferDialog } from "../sync/sync-transfer-dialog";
import { FullSyncDialog } from "../sync/full-sync-dialog";

function readPrompt(_: null, signal: AbortSignal) {
  return request("workspacePrompt", {}, signal);
}
type Notice = { title: string; message: string };

function useDesktopPrompts() {
  const revision = useRefreshRevision("orbit:promptChanged");
  const { data: prompt } = useAsyncRead(readPrompt, null, revision);
  const [notices, setNotices] = useState<Notice[]>([]);
  useEventListener("window", "orbit:notice", (event) => {
    const detail = (event as CustomEvent<Notice>).detail;
    if (detail && typeof detail.title === "string" && typeof detail.message === "string")
      setNotices((list) => [...list, detail]);
  });
  return { prompt, notices, dismissNotice: () => setNotices((list) => list.slice(1)) };
}

interface ConfirmationProps {
  /** Text prompting the user for input. */
  prompt: WorkspacePrompt;
}

export function Confirmation({ prompt }: ConfirmationProps) {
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
