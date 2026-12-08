---
"@bodash-app/cli": minor
---

Usage ping: `bodash new` now asks with **yes** as the default answer. It stays off without a terminal (CI, scripts) and with `--yes`, unless `--telemetry`; `--no-telemetry` and `DO_NOT_TRACK=1` turn it off.
