---
"@bodash-app/cli": patch
---

A connector built from a scan's proposal shows up where the scan found it: once `bodash deploy` loads `acme.hetzner`, the repository whose scan proposed `hetzner` reads through it and BoDash lists it as available, with no new scan (also for renamed connectors). A scan may name a namespaced connector, and sees what other repositories proposed, so the same service keeps one id and its identifier keys; `build-connector` names the identifier keys in `detect` for the next scans. `build-connector` has the agent deploy to the user's own instance and check it there; `bodash dev` is described as what it is: an optional scratch instance with its own empty data.
