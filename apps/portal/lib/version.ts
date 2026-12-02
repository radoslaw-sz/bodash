/** Release version: set in the image (`BODASH_VERSION`, a build arg of the Dockerfile); "dev" when run from a checkout. */
export const APP_VERSION = process.env.BODASH_VERSION ?? "dev"
