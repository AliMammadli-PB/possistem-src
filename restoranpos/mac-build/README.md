# macOS test build

Built on GitHub's macOS runner in the private repo AliMammadli-PB/possistem-mac-build.

1. Run `npm run package:win` here first: it assembles `out/`.
2. Copy into the build repo's `app/`: `out/`, `native/` (without `build/`), `database/migrations`, `database/seed`,
   `build/icon.png`, and `build/icon-mac.png` (icon.png enlarged to 1024px with `magick … -resize 1024x1024`).
   Also copy `electron-builder-mac.yml`, `mac-adhoc-sign.cjs` (as `scripts/`) and a package.json with version,
   main and electron-updater, plus `mac.yml` as `.github/workflows/mac.yml`.
3. Push. The workflow builds the core as a universal binary, packages arm64 and x64 .dmg files, ad-hoc signs them and
   launches the app once as a smoke test.
4. Download the `Possistem-Mac` artifact and upload it to `/var/www/pos-updates/mac/` (https://possistem.az/pos-updates/mac/).

No Apple Developer ID yet: Gatekeeper blocks the first launch, and auto-update is Windows-only.
