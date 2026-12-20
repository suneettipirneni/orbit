import { useButtonAction } from "@orbit/react-hooks";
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
interface ResultGroupProps {
  /** Group containing the current item. */
  group: Group;
  /** Opaque value identifying the current operation. */
  token: string;
}

export function ResultGroup({ group, token }: ResultGroupProps) {
  const { pending, run } = useButtonAction();
  const [page, setPage] = useReducer(
    (p: { offset: number; rows: string[][]; error: string }, next: Partial<typeof p>) => ({
      ...p,
      ...next,
    }),
    { offset: 0, rows: group.examples, error: "" },
  );
  async function load(offset: number) {
    return run(async (signal) => {
      setPage({ error: "" });
      try {
        const rows = await request("importRows", { token, group: group.key, offset }, signal);
        setPage({ offset, rows });
      } catch (e) {
        setPage({ error: (e as Error).message });
      }
    });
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
                  disabled={pending || !page.offset}
                  action={() => load(Math.max(0, page.offset - group.examples.length))}
                >
                  <ChevronLeft />
                </Button>
              </PaginationItem>
              <PaginationItem>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={"Next " + group.label + " results"}
                  disabled={pending || page.offset + page.rows.length >= group.count}
                  action={() => load(page.offset + page.rows.length)}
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
interface ImportResultsProps {
  /** Result returned for the current import results. */
  result: ImportReport;
  /** Opaque value identifying the current operation. */
  token: string;
}

export function ImportResults({ result, token }: ImportResultsProps) {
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
