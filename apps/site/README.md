# Orbit download site

Run `pnpm --filter @orbit/site dev` and open http://127.0.0.1:4188.
The site uses Node built-ins. It runs independently of the Electron renderer in
`apps/web`. The static assets include Inter and Orbit’s Lucide-based app icon
with their licenses.

GitHub Actions checks the site on pull requests and pushes to main. Vercel's
GitHub integration builds previews and releases main to production from
`apps/site`. The Vercel build runs the same checks before copying public assets
to `dist`. No GitHub or Vercel tokens are needed by the site.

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
