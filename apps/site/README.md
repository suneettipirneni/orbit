# Orbit download site

Run `pnpm --filter @orbit/site dev` and open http://127.0.0.1:4188.
The site uses Node built-ins. It runs independently of the Electron renderer in
`apps/web`. The static assets include Inter and Orbit’s Lucide-based app icon
with their licenses.

GitHub Actions checks the site on pull requests and pushes to main. Vercel's
GitHub integration builds previews and releases main to production from
`apps/site`. The Vercel build runs the same checks before copying public assets
to `dist`. No GitHub or Vercel tokens are needed by the site.

## Updating the product tour

The hero uses static SVG exports of Orbit’s DeckCover faces and OrbitPlanet from
`packages/ui`. The deck gradients follow `deck-cover.css`. Keep the 1200 × 630
social card in sync when the artwork or headline changes.

The library image and five silent walkthroughs show a sample profile in Orbit
v0.1.3 for Mac (`370282a`). Only record disposable sample data. Each link in the chapter
list points to a fast-start H.264 MP4 under `public/tour`, with a same-name PNG
poster. Keep both at a 3:2 aspect ratio. Each description should explain the
action and result without playback. Verify the feature availability note against
the latest published DMG when updating the tour.

The two iPhone previews are silent, looping simulator recordings with matching
PNG posters. Preserve inline playback, manual pause, and reduced-motion and
data-saver fallbacks. Use only sample data in the recordings and screenshots.
The Home Screen, Lock Screen and Dynamic Island images open at full size,
so check the entire screenshot for private information before publishing.

## Publishing a Mac release

1. Update the version in `apps/desktop/package.json` and merge the reviewed changes.
2. Run **Apple silicon Mac** from Actions on main, or push a matching stable tag
   such as `v0.1.0`. Use a new version for each release.
3. The workflow checks the workspace, builds Orbit on an arm64 Mac, tests the
   packaged collection runtime, builds a Finder disk image with an Applications
   link, and mounts it to verify signing and architecture. Only a successful
   release build publishes the DMG and SHA256SUMS. Pull requests never publish.
4. Check the release notes and download. The app uses ad-hoc signing. Keep the
   warning on the page and in the workflow until Developer ID signing and
   notarization are in place.

The site reads GitHub Releases at `/api/release`. It scans up to 90 releases in
publication order for the first published stable version with a nonempty
`Orbit-macOS-arm64.dmg`. Vercel caches successful matches for two minutes and
can serve stale data for one more minute during refresh. No redeploy is needed.
Without a compatible release, the page offers source and build instructions.
If the API is unavailable the static button uses GitHub's latest-release URL.
