# Changesets

One release version for the product: the image and the `@bodash-app/cli` npm package
share it (`fixed` group in `config.json`), so `bodash init` can pick the image
tag from its own version. `@bodash/sdk` (a later phase) gets its own semver.

Add a change with `pnpm changeset`, release with `pnpm changeset version` and a
`vX.Y.Z` tag (`.github/workflows/release.yml`).
