import { Report } from "../../lib/async-content";
import { OperationStatus } from "@orbit/ui/components/operation-status";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { FieldSet } from "@orbit/ui/components/ui/field";
import { WorkspacePath } from "../workspace/workspace-path";
import { ImportResults } from "./import-results";
import { useTextImport } from "./use-text-import";
import { FileText, FolderOpen } from "lucide-react";
import type { DeckRow, TextPreview } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";

import { ImportSettings } from "./import-settings";
import { ContentPreview } from "./content-preview";
import { FieldMapping } from "./field-mapping";

interface TextImportProps {
  /** Starting value before any local edits. */
  initial: TextPreview;
  /** Decks included in this text import. */
  decks: DeckRow[];
  /** Reports the chosen item to the owner. */
  choose: () => void;
  /** Dismisses the current surface. */
  close: () => void;
}

export function TextImport({ initial, decks, choose, close }: TextImportProps) {
  const { s, setOptions, parse, finish } = useTextImport(initial, close);
  return (
    <div className="content text-import @container flex min-h-0 flex-col overflow-hidden">
      <WorkspacePath title={s.result ? "Import complete" : "Import text file"} />
      <div className="import-workspace min-h-0 flex-1 overflow-auto">
        <div className="import-source flex min-w-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3 text-control">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
            <FileText className="size-5 text-primary" />
          </div>
          <div>
            <strong className="block break-all font-medium">{s.file.name}</strong>
            <small className="block text-xs text-muted-foreground">
              {s.file.bytes.toLocaleString()} bytes · UTF-8
            </small>
          </div>
          <div className="hidden border-l border-border pl-4 text-xs @min-[620px]:block">
            <small className="block text-xs text-muted-foreground">Modified</small>
            {new Date(s.file.modified).toLocaleString()}
          </div>
          <Button variant="outline" className="ml-auto" disabled={s.pending} action={choose}>
            <FolderOpen />
            Choose file…
          </Button>
        </div>
        <Report
          source={s.source}
          fallback={<OperationStatus title={s.phase} description={s.file.name} />}
        />
        {s.error && (
          <Alert variant="destructive">
            <AlertDescription>{s.error}</AlertDescription>
          </Alert>
        )}
        {s.result ? (
          <>
            <ImportResults result={s.result} token={s.file.token} />
          </>
        ) : (
          <>
            <FieldSet
              className="import-layout grid min-h-0 min-w-0 grid-cols-1 gap-0 @min-[850px]:grid-cols-[minmax(0,1fr)_280px]"
              disabled={s.pending}
              aria-busy={s.pending}
            >
              <section className="import-options min-w-0 overflow-auto border-border bg-card @min-[850px]:col-start-2 @min-[850px]:row-start-1 @min-[850px]:border-l">
                <header className="border-b border-border px-3 py-3">
                  <h2 className="text-section">Import settings</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Destination and duplicate handling
                  </p>
                </header>
                <ImportSettings
                  file={s.file}
                  options={s.options}
                  decks={decks}
                  patch={setOptions}
                  parse={parse}
                />
              </section>
              <div className="import-data grid min-w-0 content-start gap-5 overflow-auto p-4 @min-[850px]:col-start-1 @min-[850px]:row-start-1">
                <FieldMapping file={s.file} options={s.options} patch={setOptions} />
                <ContentPreview file={s.file} options={s.options} />
              </div>
            </FieldSet>
          </>
        )}
      </div>
      <footer className="static shrink-0">
        {s.result ? (
          <Button disabled={s.pending} action={() => finish(true)}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="outline" disabled={s.pending} action={() => finish(true)}>
              Cancel
            </Button>
            <Button
              disabled={
                s.pending || (!!s.options.typeId && !s.options.fields[0]) || !s.file.rows.length
              }
              action={() => finish(false)}
            >
              {s.pending ? "Working…" : "Import notes"}
            </Button>
          </>
        )}
      </footer>
    </div>
  );
}
