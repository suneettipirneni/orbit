# Orbit web controls

`@orbit/ui` contains shared React controls and CSS for the [web workspace](../../apps/web/README.md) and Electron windows. The mobile app has its own [native controls](../../apps/mobile/src/ui.tsx).

## Use a control

```tsx
import { Button } from "@orbit/ui/button";

interface SaveButtonProps {
  /** Persists the current changes and honors cancellation on unmount. */
  save: (signal: AbortSignal) => Promise<void>;
}

export function SaveButton({ save }: SaveButtonProps) {
  return <Button action={save}>Save changes</Button>;
}
```

Return the promise from the action. [Button](src/components/ui/button.tsx) uses [useButtonAction](../react-hooks/README.md) to reject duplicate activation and expose the pending state through `disabled` and `aria-busy`. An `onClick` handler can prevent the action by calling `event.preventDefault()`.

For a panel that switches between docked and modal layouts, see [DetailDrawer](src/detail-drawer.tsx). Supply a focus return target and a descriptive title. Check keyboard dismissal and focus restoration in drawer mode.

## Follow DOM events

[useEventListener](src/hooks/use-event-listener.ts) accepts `"window"`, `"document"` or a ref to a mounted element. Set `enabled` to detach while inactive. The listener sees the latest callback without resubscribing on every render. [useScroll](src/hooks/use-scroll.ts) composes it with a layout effect to align content before paint and on scroll.

## Style and verify

[theme.css](src/theme.css) brings together typography, color, motion and component styles. The [web stylesheet](../../apps/web/src/styles.css) imports the theme and drawer CSS and registers this package with Tailwind. Check the [export map](package.json) when adding a public entry point.

From the repository root, run `pnpm --filter @orbit/ui check` and `pnpm --filter @orbit/web build`. Use `pnpm dev` to inspect the consuming screen in light and dark appearance. For changes to focus or shortcuts, exercise the Electron windows with `pnpm test:desktop`.
