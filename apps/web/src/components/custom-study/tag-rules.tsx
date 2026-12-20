import { Search } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { SelectField } from "@orbit/ui/components/select-field";
import type { TagChoice } from "./use-study-draft";
interface TagRulesProps {
  /** Conditions used to build the search. */
  rules: Map<string, TagChoice>;
  /** Search expression used to select matching records. */
  query: string;
  /** Replaces the current search expression. */
  setQuery: (query: string) => void;
  /** Reports the edited value to the owner. */
  change: (name: string, value: TagChoice) => void;
}

export function TagRules({ rules, query, setQuery, change }: TagRulesProps) {
  const visible = [...rules].filter(([tag]) => tag.toLowerCase().includes(query.toLowerCase()));
  const selected = [...rules].filter(([, rule]) => rule !== "any");
  return (
    <section className="study-tags">
      <header>
        <h3>Tags</h3>
        {rules.size > 0 && (
          <InputGroup className="w-32">
            <InputGroupInput
              type="search"
              aria-label="Find tag"
              placeholder="Find tag"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
          </InputGroup>
        )}
      </header>
      {visible.length ? (
        <div className="study-rule-table">
          <Table aria-label="Tag rules">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Tag</TableHead>
                <TableHead scope="col">Rule</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map(([tag, value]) => (
                <TableRow key={tag}>
                  <TableHead scope="row" dir="auto">
                    {tag}
                  </TableHead>
                  <TableCell>
                    <SelectField
                      aria-label={"Rule for " + tag}
                      data-rule={value}
                      value={value}
                      onValueChange={(selectionValue) => change(tag, selectionValue as TagChoice)}
                      items={[
                        { label: "Any", value: "any" },
                        { label: "Include", value: "include" },
                        { label: "Exclude", value: "exclude" },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p>{rules.size ? "No matching tags." : "This deck has no tags."}</p>
      )}
      {selected.length > 0 && (
        <p className="study-tag-summary">
          {["include", "exclude"].map((rule) => {
            const names = selected.filter(([, value]) => value === rule).map(([name]) => name);
            return names.length ? (
              <span key={rule}>
                <strong>{rule === "include" ? "Include" : "Exclude"}</strong> {names.join(", ")}
              </span>
            ) : null;
          })}
        </p>
      )}
    </section>
  );
}
