---
"@bodash-app/cli": minor
"@bodash/portal": minor
---

Your own BoDash project: `bodash new <namespace>` makes a repository for your own connectors (written against `@bodash-app/sdk` from npm) and sandbox blocks, next to the instance that runs them. `bodash dev` runs a second instance that reloads the connectors as you edit, `bodash deploy` bundles them and restarts the instance (no image to build: the official image loads the bundle at start-up), `bodash blocks pull` keeps sandbox blocks in git, and `bodash upgrade` checks the new image runs the project's connectors first. `@bodash/sdk` is now `@bodash-app/sdk` (1.2.0, with `./build`).
