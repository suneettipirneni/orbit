import { useButtonAction } from "@orbit/react-hooks";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { FolderOutput, RefreshCw } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
interface FilterMaintenanceProps {
  /** Identifier for this filter maintenance. */
  id: number;
  /** Total number of matching items. */
  total: number;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function FilterMaintenance({ id, total, refresh }: FilterMaintenanceProps) {
  const { pending, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  function run(action: "empty" | "rebuild") {
    return execute(async (signal) => {
      setError("");
      try {
        await request("manageFilter", { deckId: id, action }, signal);
        await refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }
  return (
    <section className="deck-session">
      <h3>Filtered cards</h3>
      <p className="my-2 text-control text-muted-foreground">
        Emptying returns cards to their home decks. Rebuilding runs the saved filter again.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} action={() => run("rebuild")}>
          <RefreshCw />
          Rebuild deck
        </Button>
        <Button variant="outline" disabled={!total || pending} action={() => run("empty")}>
          <FolderOutput />
          Empty deck
        </Button>
      </div>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
