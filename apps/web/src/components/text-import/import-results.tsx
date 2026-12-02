import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Pagination, PaginationContent, PaginationItem } from "@orbit/ui/components/ui/pagination";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@orbit/ui/components/ui/collapsible";
import { useReducer } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ImportReport } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

type Group = ImportReport["groups"][number];
function ResultGroup({ group, token }: { group: Group; token: string }) {
  const [page, setPage] = useReducer(
    (
      p: { offset: number; rows: string[][]; pending: boolean; error: string },
      next: Partial<typeof p>,
    ) => ({ ...p, ...next }),
    { offset: 0, rows: group.examples, pending: false, error: "" },
  );
  async function load(offset: number) {
    setPage({ pending: true, error: "" });
    try {
      const rows = await request("importRows", { token, group: group.key, offset });
      setPage({ offset, rows, pending: false });
    } catch (e) {
      setPage({ pending: false, error: (e as Error).message });
    }
  }
  return (
    <Collapsible className="import-result">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
        <span>{group.label}</span>
        <b>{group.count.toLocaleString()}</b>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol start={page.offset + 1}>
          {page.rows.map((fields, i) => (
            <li key={i}>{fields.join(" · ")}</li>
          ))}
        </ol>
        {group.count > group.examples.length && (
          <Pagination
            className="items-center justify-end gap-2"
            aria-label={group.label + " result pages"}
          >
            <span>
              {page.offset + 1}–{page.offset + page.rows.length} of {group.count.toLocaleString()}
            </span>
            <PaginationContent>
              <PaginationItem>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={"Previous " + group.label + " results"}
                  disabled={page.pending || !page.offset}
                  onClick={() => load(Math.max(0, page.offset - group.examples.length))}
                >
                  <ChevronLeft />
                </Button>
              </PaginationItem>
              <PaginationItem>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={"Next " + group.label + " results"}
                  disabled={page.pending || page.offset + page.rows.length >= group.count}
                  onClick={() => load(page.offset + page.rows.length)}
                >
                  <ChevronRight />
                </Button>
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        )}
        {page.error && (
          <Alert variant="destructive">
            <AlertDescription>{page.error}</AlertDescription>
          </Alert>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
export function ImportResults({ result, token }: { result: ImportReport; token: string }) {
  return (
    <section className="import-panel">
      <header>
        <h2>Import results</h2>
        <small>{result.found.toLocaleString()} rows processed</small>
      </header>
      {result.warning && <p role="status">{result.warning}</p>}
      {result.groups.map((group) => (
        <ResultGroup key={group.key} group={group} token={token} />
      ))}
    </section>
  );
}
