import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { useState } from "react";
import { answerIndex, applySuggestion, type Passage } from "./selection";
import { useClozeSuggestion } from "./use-cloze-suggestion";

interface SuggestionPanelProps {
  /** Source text for the cloze suggestion. */
  passage: Passage;
  /** Zero-based position in Anki's stored order. */
  ordinal: number;
  /** Dismisses the current surface. */
  close: () => void;
}

export function SuggestionPanel({ passage, ordinal, close }: SuggestionPanelProps) {
  const { source, result, retry } = useClozeSuggestion(passage.text);
  const [edited, setEdited] = useState<string>();
  const [error, setError] = useState("");
  const answer = edited ?? (result && "answer" in result ? result.answer : "");
  const index = answerIndex(passage.text, answer);
  function apply() {
    try {
      applySuggestion(passage, answer, ordinal);
      close();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section
      className="cloze-suggestion"
      aria-label="Cloze suggestion"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
          passage.field.focus();
        }
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          if (index >= 0) apply();
        }
      }}
    >
      <header>
        <h3>Suggest cloze</h3>
        <small>Apple Intelligence · On device</small>
      </header>
      <p className="cloze-passage" dir="auto">
        <span className="passage-label">Selected passage</span>
        <span className="passage-text">
          {index < 0 ? (
            passage.text
          ) : (
            <>
              {passage.text.slice(0, index)}
              <mark>{answer}</mark>
              {passage.text.slice(index + answer.length)}
            </>
          )}
        </span>
      </p>
      <div className="cloze-entry">
        <Read
          source={source}
          fallback={<Skeleton role="status" aria-label="Finding an answer" className="h-4 w-2/3" />}
        >
          {(result) => (
            <>
              <Field>
                <FieldLabel htmlFor="cloze-words">Words to hide</FieldLabel>
                <Input
                  id="cloze-words"
                  value={answer}
                  onChange={(e) => {
                    setEdited(e.target.value);
                    setError("");
                  }}
                />
              </Field>
              {"error" in result && <p role="status">{result.error}</p>}
              {index < 0 && !("error" in result) && (
                <p role="status">Enter words that occur exactly once in the passage.</p>
              )}
            </>
          )}
        </Read>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <footer>
          {result && "error" in result && (
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                setEdited(undefined);
                retry();
              }}
            >
              Retry
            </Button>
          )}
          <Button
            variant="outline"
            type="button"
            onClick={() => {
              close();
              passage.field.focus();
            }}
          >
            Dismiss
          </Button>
          <Button variant="outline" type="button" disabled={!result || index < 0} onClick={apply}>
            Insert into text
          </Button>
        </footer>
      </div>
    </section>
  );
}
