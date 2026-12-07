---
"@bodash-app/cli": minor
"@bodash/portal": patch
---

An easier start. `bodash init` puts the instance in `~/.bodash` (`BODASH_HOME` or `--dir` to change it) instead of the current directory, so its `.env` never ends up in a repository, and writes a `.gitignore` for `.env` and `backups/`. It asks only about telemetry: the port is the first free one from 3000, and the URL follows it unless `--url` says otherwise. It opens BoDash already signed in, through a one-time link valid for 10 minutes; `bodash open` makes a new one. The `claude mcp add` command printed by `init` and by BoDash (Tokens, first run) now has `-s user`, so BoDash's tools work in every repository, not only in the directory where the command was typed.
