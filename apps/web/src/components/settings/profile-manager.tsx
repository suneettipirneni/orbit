import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { Field, FieldLabel, FieldError, FieldDescription } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { useProfileManager } from "./use-profile-manager";

export function ProfileManager() {
  const { state, update, run } = useProfileManager();
  const { open, source, overview, mode, busy, selected, name, error } = state;
  function submit() {
    if (mode === "create") run({ action: "create", name });
    if (mode === "rename") run({ action: "rename", name: selected, next: name });
    if (mode === "remove") run({ action: "remove", name: selected });
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!busy) update({ open });
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "list"
              ? "Profiles"
              : mode === "create"
                ? "New profile"
                : mode === "rename"
                  ? "Rename profile"
                  : "Remove profile"}
          </DialogTitle>
          <DialogDescription>
            Each profile keeps its own cards, media, settings and backups.
          </DialogDescription>
        </DialogHeader>
        {mode === "list" ? (
          <div className="grid max-h-80 gap-2 overflow-y-auto">
            {source && (
              <Read
                source={source}
                fallback={<SkeletonRows aria-label="Loading profiles" rows={5} />}
              >
                {(initial) => {
                  const list = overview ?? initial;
                  return list.names.map((profile) => (
                    <div
                      key={profile}
                      className="flex items-center justify-between gap-3 rounded-lg border p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{profile}</p>
                        {profile === list.active && (
                          <p className="text-sm text-muted-foreground">Current profile</p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            update({ mode: "rename", selected: profile, name: profile, error: "" })
                          }
                        >
                          Rename
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy || list.names.length <= 1}
                          onClick={() => update({ mode: "remove", selected: profile, error: "" })}
                        >
                          Remove
                        </Button>
                        {profile !== list.active && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            action={() => run({ action: "switch", name: profile })}
                          >
                            Open
                          </Button>
                        )}
                      </div>
                    </div>
                  ));
                }}
              </Read>
            )}
            <p className="text-sm text-muted-foreground">
              Changing the current profile safely closes this workspace and reopens Orbit.
            </p>
          </div>
        ) : mode === "remove" ? (
          <p>
            Move <strong>{selected}</strong> and its collection, media and backups to the system
            Trash? You can recover the folder from Trash.
            {selected === overview?.active &&
              " Orbit will reopen another profile after closing this one."}
          </p>
        ) : (
          <Field>
            <FieldLabel htmlFor="profile-name">Profile name</FieldLabel>
            <Input
              id="profile-name"
              value={name}
              disabled={busy}
              maxLength={80}
              onChange={(event) => update({ name: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter" && name.trim() && !busy) submit();
              }}
            />
            <FieldDescription>
              {mode === "create"
                ? "Creates an empty local collection. Your current profile stays open."
                : "Cards, media and settings stay together."}
            </FieldDescription>
          </Field>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              mode === "list" ? update({ open: false }) : update({ mode: "list", error: "" })
            }
          >
            {mode === "list" ? "Close" : "Cancel"}
          </Button>
          {mode === "list" ? (
            <Button disabled={busy} onClick={() => update({ mode: "create", name: "", error: "" })}>
              New profile
            </Button>
          ) : (
            <Button
              variant={mode === "remove" ? "destructive" : "default"}
              disabled={busy || (mode !== "remove" && !name.trim())}
              action={submit}
            >
              {busy
                ? "Working…"
                : mode === "remove"
                  ? "Move to Trash"
                  : mode === "create"
                    ? "Create profile"
                    : "Save name"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
