---
"@bodash-app/cli": patch
---

`bodash new` works with npm 10 (Node 20 and 22) again: the project it writes pins `vitest` to `~4.0.18`. vitest 4.1 made `vite` a required peer, and npm 10 stopped `npm install` on it with "Cannot read properties of null (reading 'edgesOut')".
