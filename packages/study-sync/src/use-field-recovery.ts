import { useAsyncRead, withCleanup } from "@orbit/react-hooks";
import { useMediaStatus, useMutation } from "@orbit/sync-client/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { attachmentVersions, useAttachmentHistory } from "./use-attachment-history.ts";

const loadAttachments = () => import("./field-attachments.ts");

type Selection = Commands["copyRetainedAttachment"]["input"];
export interface RecoveryHost {
  /** Reads data from the host. */
  read: Parameters<typeof useAttachmentHistory>[0];
  /** Copies the selected content. */
  copy: (selection: Selection) => Promise<string>;
}

export interface RecoveryField {
  /** Field content with markup preserved. */
  html: string;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports whether an operation is in progress. */
  busy: (value: boolean) => void;
  /** Reports the edited value to the owner. */
  change: (html: string) => void;
}

async function inspect(html: string) {
  const { fieldFiles } = await loadAttachments();
  return fieldFiles(html);
}

// Defer HTML parsing until the user opens the control. Never put draft
// contents in a profile-wide query key. Only the immutable history pages
// are shared between fields, notes and the standalone history screen.
export function useFieldRecovery(field: RecoveryField) {
  const { html } = field;
  // An ordered deletion can still have an earlier version on disk.
  // Use a cheap markup check until the user requests the full parser.
  const available = useMediaStatus(
    (media) =>
      media.conflicts > 0 ||
      (media.cursor > 0 && /<(?:img|audio|video|source|object)\b|\[sound:/i.test(html)),
  );
  const [open, setOpen] = useState(false);
  const { data, error } = useAsyncRead(inspect, html, undefined, { enabled: open && available });
  function change(next: string) {
    field.change(next);
    setOpen(false);
  }
  return { available, open, toggle: () => setOpen(!open), files: data, error, change };
}

export function useFieldVersions(host: RecoveryHost, field: RecoveryField, name: string) {
  const history = useAttachmentHistory(host.read, name);
  // Native keyboards can deliver a final text change while the field
  // is becoming disabled. A slow disk copy must never undo that edit.
  const latest = useRef<string | null>(field.html);
  useLayoutEffect(() => {
    latest.current = field.html;
    return () => {
      latest.current = null;
    };
  }, [field.html]);
  const copy = useMutation(async (choice: Omit<Selection, "name">) => {
    field.busy(true);
    await withCleanup(
      async () => {
        const { relinkField } = await loadAttachments();
        const filename = await host.copy({ ...choice, name });
        if (latest.current !== field.html) throw Error("The field changed while copying.");
        field.change(relinkField(field.html, name, filename));
      },
      () => {
        field.busy(false);
      },
    );
  });
  const entries = history.page?.entries.map((entry) => ({
    cursor: entry.cursor,
    choices: attachmentVersions(entry).flatMap(({ label, digest }) => {
      if (!digest) return [];
      return {
        label: "Use " + label.toLowerCase() + " version",
        // The mutation exposes failures inline and leaves the draft untouched.
        apply: () => void copy.run({ cursor: entry.cursor, digest }).catch(() => undefined),
      };
    }),
  }));
  return {
    entries,
    retry: history.retry,
    older: history.older,
    newest: history.newest,
    disabled: field.disabled || copy.pending,
    failed: copy.error !== undefined,
  };
}
