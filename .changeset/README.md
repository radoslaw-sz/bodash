# Changesets

One release version for the product: the image and the `@bodash-app/cli` npm package
share it (`fixed` group in `config.json`), so `bodash init` can pick the image
tag from its own version. `@bodash-app/sdk` gets its own semver (published by the release when its version is new).

Add a change with `pnpm changeset`, release with `pnpm changeset version` and a
`vX.Y.Z` tag (`.github/workflows/release.yml`).
