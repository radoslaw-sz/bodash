declare const __BODASH_CLI_VERSION__: string | undefined

/** This CLI's release version (injected when bundled; "dev" when run from a checkout). It is also the image tag `init` and `upgrade` use. */
export const CLI_VERSION = typeof __BODASH_CLI_VERSION__ === "undefined" ? "dev" : __BODASH_CLI_VERSION__
