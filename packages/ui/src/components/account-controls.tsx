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

interface AccountIdProps {
  /** Identifier for this account ID. */
  id: string;
  /** Whether to offer desktop pairing by code. */
  desktopCode?: boolean;
}

export function AccountId({ id, desktopCode = false }: AccountIdProps) {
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

interface EditNameProps {
  /** Discriminator used to interpret this edit name. */
  kind: "device" | "passkey";
  /** Name identifying this edit name. */
  name: string;
  /** Supporting text that explains the choice. */
  description: string;
  /** Persists the current edits. */
  save: (value: string) => Promise<boolean>;
}

export function EditName({ kind, name, description, save }: EditNameProps) {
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

interface ConfirmProps {
  /** Control used to open the surface. */
  trigger: ReactElement;
  /** Heading shown to the user. */
  title: string;
  /** Supporting text that explains the choice. */
  description: string;
  /** Primary action offered to the user. */
  action: string;
  /** Accepts the pending operation. */
  confirm: () => void;
}

export function Confirm({ trigger, title, description, action, confirm }: ConfirmProps) {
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
