# Orbit web workspace

`@orbit/web` is the React frontend for the local browser workspace and Electron windows. The public download pages live in [apps/site](../site/README.md).

## Run and rebuild

After [source setup](../../README.md#run-from-source-on-macos), run `pnpm dev` from the root and open the private URL it prints. This builds the workspace and starts the [local API](../api/README.md). The server reads compiled assets from `apps/web/dist` and discovers chunk names at startup. Restart `pnpm dev` after changing the frontend. Use `pnpm desktop` to test native menus and separate windows.

## Follow a feature

- [main.tsx](src/main.tsx) selects the window and starts preloads. [ActiveScreen](src/components/workspace/active-screen.tsx) selects the main workspace content. [Navigation](src/components/workspace/use-workspace-navigation.tsx) coordinates screen transitions and editor state.
- In the card browser, start with [results](src/components/card-browser/use-browser-results.ts) for page loading and [selection](src/components/card-browser/use-browser-selection.ts) for selection across pages. [API requests](src/lib/api.ts) use [shared command types](../../packages/contracts/README.md).
- [styles.css](src/styles.css) imports the [UI theme](../../packages/ui/README.md) and registers both source trees for Tailwind. Keep feature-specific styles beside their components and import them here.

## Verify

```sh
pnpm --filter @orbit/web check
pnpm --filter @orbit/web test
pnpm --filter @orbit/web build
```

For a browser or deck layout change, check a narrow drawer and a docked detail pane at 1200 CSS pixels or wider. After a full build, `node apps/desktop/test/responsiveness.ts` exercises keyboard navigation, scroll restoration and rendering with a large collection.
