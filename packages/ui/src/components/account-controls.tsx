import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogClose,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { Check, Copy, Pencil } from "lucide-react";
import { useState, type ReactElement } from "react";

export function AccountId({ id, desktopCode = false }: { id: string; desktopCode?: boolean }) {
  const [state, setState] = useState(desktopCode ? "Copy desktop code" : "Copy account ID");
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-chrome px-3 py-1">
      <code
        className={
          desktopCode
            ? "flex-1 select-all text-title tracking-widest"
            : "flex-1 select-all text-caption"
        }
        id={desktopCode ? undefined : "user"}
        aria-label={desktopCode ? "Desktop code" : "Account ID"}
      >
        {id}
      </code>
      <Button
        variant="ghost"
        size="icon"
        title={state}
        aria-label={state}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(id);
            setState("Copied");
          } catch {
            setState("Select the text to copy it manually");
          }
        }}
      >
        {state === "Copied" ? <Check /> : <Copy />}
      </Button>
      <span className={state.startsWith("Select") ? "text-caption" : "sr-only"} role="status">
        {state}
      </span>
    </div>
  );
}

export function EditName({
  kind,
  name,
  description,
  save,
}: {
  kind: "device" | "passkey";
  name: string;
  description: string;
  save: (value: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={"Rename " + name} />}
      >
        <Pencil className="size-3.5" />
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Rename {kind}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get("name")).trim();
            if (!value) return;
            setOpen(false);
            void save(value);
          }}
        >
          <Field>
            <FieldLabel htmlFor="rename">New name</FieldLabel>
            <Input
              name="name"
              id="rename"
              defaultValue={name}
              onFocus={(event) => event.target.select()}
              maxLength={60}
              required
              pattern=".*\S.*"
            />
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button type="submit">Save name</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Confirm({
  trigger,
  title,
  description,
  action,
  confirm,
}: {
  trigger: ReactElement;
  title: string;
  description: string;
  action: string;
  confirm: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <DialogClose render={<Button variant="destructive" onClick={confirm} />}>
            {action}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
