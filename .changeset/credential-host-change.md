---
"@bodash/portal": patch
---

Changing a connection's address (GitLab's or Sentry's URL) now requires entering its token again, so a stored token is never sent to a server it was not entered for. Connectors mark such fields with `kind: "url"` (`@bodash-app/sdk` 1.2.0).
