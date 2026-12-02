import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { FolderOutput, RefreshCw } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
export function FilterMaintenance({
  id,
  total,
  refresh,
}: {
  id: number;
  total: number;
  refresh: () => void;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function run(action: "empty" | "rebuild") {
    setPending(true);
    setError("");
    try {
      await request("manageFilter", { deckId: id, action });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="deck-session">
      <h3>Filtered cards</h3>
      <p className="my-2 text-control text-muted-foreground">
        Emptying returns cards to their home decks. Rebuilding runs the saved filter again.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => void run("rebuild")}>
          <RefreshCw />
          Rebuild deck
        </Button>
        <Button variant="outline" disabled={!total || pending} onClick={() => void run("empty")}>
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
