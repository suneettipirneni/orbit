import { useButtonAction, type RunAction } from "@orbit/react-hooks";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { useState, type ComponentType, type ReactNode } from "react";

export interface ProfileControlProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export interface ProfileFormProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

interface ProfileDialogProps extends ProfileControlProps {
  /** Control used to open the surface. */
  trigger: string;
  /** Heading shown to the user. */
  title: string;
  /** Supporting text that explains the choice. */
  description: ReactNode;
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
  /** Form element that owns the input. */
  form: ComponentType<ProfileFormProps>;
}

export function ProfileDialog({
  profile,
  refresh,
  trigger,
  title,
  description,
  className,
  form: Form,
}: ProfileDialogProps) {
  const [open, setOpen] = useState(false);
  const { pending: busy, run } = useButtonAction();
  const close = () => setOpen(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="secondary" />}>{trigger}</DialogTrigger>
      <DialogContent className={className}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {open && (
          <Form
            profile={profile}
            busy={busy}
            runAction={run}
            close={close}
            saved={() => {
              close();
              refresh();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
