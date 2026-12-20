# Orbit React hooks

`@orbit/react-hooks` supplies the web and mobile apps with React Actions and Suspense reads. The hooks accept application callbacks. The caller chooses the transport and handles user-facing errors.

## Load a record

Mount [useAsyncRead](src/use-async-read.ts) above the Suspense boundary. Its effect starts the read after the parent commits, so a child should consume the promise. Keep the loader stable. The hook compares arrays and plain objects one level deep, so nested objects must retain their identity for the same read.

```tsx
import { Suspense, use } from "react";
import { useAsyncRead, type ReadResult } from "@orbit/react-hooks";

interface TitleProps {
  /** Pending read for the selected heading. */
  source: Promise<ReadResult<string>>;
}

export function Title({ source }: TitleProps) {
  const result = use(source);
  return result.error ?? result.data;
}

interface HeadingProps {
  /** Record whose title should appear. */
  id: string;
  /** Loads the title and honors cancellation when the selection changes. */
  load: (id: string, signal: AbortSignal) => Promise<string>;
}

export function Heading({ id, load }: HeadingProps) {
  const { source } = useAsyncRead(load, id);
  return (
    <Suspense key={id} fallback="Loading…">
      <Title source={source} />
    </Suspense>
  );
}
```

Change the revision argument to refresh the same record. A refresh keeps the existing snapshot visible. Use `initial` for a first read started before mount and `provided` for a promise tied to the exact current key and revision.

Use `delayMs` to wait for edits to settle before starting a read. For collection data that must follow sync updates, use a [live query](../sync-client/README.md).

## Place effects in named hooks

Keep a feature-specific hook beside the component that uses it. For example, [useCardMotion](../../apps/mobile/src/review-card.tsx) owns the review card animation. Share primitives when multiple features need the same behavior. [useTimeout](src/use-timeout.ts) restarts when its input or delay changes and invokes the latest callback when the deadline arrives.

## Choose an action

- [useButtonAction](src/use-button-action.ts) claims a press immediately. Share one `run` across a toolbar and its keyboard shortcuts to prevent duplicate writes. Use `openDialog` for a native prompt that may need another React action before dismissal.
- [useLatestAction](src/use-value-action.ts) aborts a superseded value change. Check the signal before applying results from native operations that can finish after cancellation. `useValueAction` adds an optimistic displayed value.

From the root, run `pnpm --filter @orbit/react-hooks check`. Exercise the [mobile review session](../../apps/mobile/src/use-review-session.ts) with `pnpm --filter @orbit/mobile test` after `pnpm build`. The [UI button](../ui/src/components/ui/button.tsx) is a web example.
