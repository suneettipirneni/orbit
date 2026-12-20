import { useImperativeHandle, useRef, type Ref } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";

export interface EditorNavigation {
  /** Resolves pending edits before navigating away. */
  leave: (next: () => void) => void;
}

/** All exits share the form's discard prompt, including changing the edited note. */
export function useEditorNavigation({
  navigation,
  busy,
  dirty,
  confirm,
  close,
  saved,
}: {
  navigation?: Ref<EditorNavigation>;
  busy: boolean;
  dirty: boolean;
  confirm: (open: boolean) => void;
  close: () => void;
  saved: () => void;
}) {
  const pending = useRef<(() => void) | undefined>(undefined);
  useExitGuard("Note editor", dirty, busy);
  useImperativeHandle(navigation, () => ({
    leave(next) {
      if (busy) return;
      if (!dirty) {
        next();
        return;
      }
      pending.current = next;
      confirm(true);
    },
  }));
  function finish(after: () => void) {
    const next = pending.current;
    pending.current = undefined;
    after();
    next?.();
  }
  return {
    close: () => finish(close),
    saved: () => finish(saved),
    keepEditing() {
      pending.current = undefined;
      confirm(false);
    },
  };
}
