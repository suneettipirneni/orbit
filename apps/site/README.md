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

The iPhone preview is a silent, looping simulator recording with a matching
PNG poster. Preserve inline playback, manual pause, and reduced-motion and
data-saver fallbacks. Use only sample data in the recordings and screenshots.
The Home Screen, Lock Screen and Dynamic Island images open at full size,
so check the entire screenshot for private information before publishing.

## Setting up desktop updates

Use one persistent Ed25519 key pair for official releases. Generate it once on a
trusted machine with OpenSSL 3, outside the checkout. Keep an encrypted backup
of the private key. From a secure directory, configure GitHub Actions with

```sh
umask 077
openssl genpkey -algorithm ED25519 -out orbit-update-private.pem
openssl pkey -in orbit-update-private.pem -pubout -out orbit-update-public.pem
gh variable set ORBIT_UPDATE_PUBLIC_KEY --repo suneettipirneni/orbit < orbit-update-public.pem
gh secret set ORBIT_UPDATE_PRIVATE_KEY --repo suneettipirneni/orbit < orbit-update-private.pem
```

The release job embeds the public key in Orbit and signs the version, archive
name, byte length and SHA-256 digest with the private key. Missing or mismatched
keys stop publication. Pull requests and branch test builds use disposable keys.
Changing the public key requires a manual install for existing users.

Users install the first update-capable DMG manually. Orbit checks GitHub Releases
after 15 seconds and every four hours. Keep the latest stable release pointed at a
complete Mac release with both `Orbit-macOS-arm64.json` and `Orbit-macOS-arm64.zip`.
Use **Orbit → Check for Updates…** for an immediate check. The sidebar and menu
offer a restart after verification. Cancelling the quit keeps the update ready.
Orbit needs a writable installation on the same volume as its application data.
The update signature is independent of Apple notarization.

## Publishing a Mac release

1. Update the version in `apps/desktop/package.json` and merge the reviewed changes.
2. Push the matching stable tag (for example `v0.1.9`), or run **Orbit CI and Mac releases**
   from Actions on main with **Publish the next stable version from main** selected.
   Leave the box unchecked to rehearse packaging with a temporary update key.
   Publishing requires a commit on main and a version newer than the latest release.
3. The workflow checks the workspace, builds Orbit on an arm64 Mac, tests the
   packaged collection runtime, builds a Finder disk image with an Applications
   link, and mounts it to verify signing and architecture. Only a successful
   release build publishes the DMG, update ZIP, signed manifest and SHA256SUMS. Pull requests never publish.
4. The publish job creates a draft, downloads it again, compares its checksums
   with the tested artifact and only then marks it as latest. If verification
   fails, inspect the draft and its tag before retrying. Existing releases
   are never overwritten. Verify the public download and update prompt.

### Developer ID and notarization

By default Orbit retains its ad-hoc signature and the release warns about
Gatekeeper. For Apple signing, configure the following in repository Actions
settings before setting the variable `ORBIT_NOTARIZE` to `true`.

- Store the base64-encoded Developer ID Application certificate and private
  key exported as a P12 in the secret `APPLE_CERTIFICATE_BASE64`. Store its
  password in `APPLE_CERTIFICATE_PASSWORD`.
- Store the base64-encoded App Store Connect team API key P8 in the secret
  `APPLE_API_KEY_BASE64`. Set the variables `APPLE_API_KEY_ID` and
  `APPLE_API_ISSUER` to the corresponding key ID and issuer UUID.
- The release job uses Electron's macOS signer with hardened runtime, submits
  the app to Apple, staples the ticket and checks Gatekeeper before creating
  either download. When enabled, missing credentials or a failed assessment
  stop the release. Update the download page's warning after the first verified
  notarized release. The Ed25519 update keys are still required.

The site reads GitHub Releases at `/api/release`. It scans up to 90 releases in
publication order for the first published stable version with a nonempty
`Orbit-macOS-arm64.dmg`. Vercel caches successful matches for two minutes and
can serve stale data for one more minute during refresh. No redeploy is needed.
Without a compatible release, the page offers source and build instructions.
If the API is unavailable the static button uses GitHub's latest-release URL.
