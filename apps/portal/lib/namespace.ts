/**
 * The namespace of this instance's BoDash project (`bodash new` writes BODASH_NAMESPACE into its .env): a
 * connector a scan proposes is offered as the user's own, `build-connector <namespace>.<id>`, in that project.
 * Unset (a checkout, a hand-made deployment): the plain id, i.e. a built-in connector.
 */
export function projectNamespace(): string | undefined {
  const ns = process.env.BODASH_NAMESPACE?.trim()
  return ns && /^[a-z0-9][a-z0-9-]*$/.test(ns) ? ns : undefined
}

/** The id to build a proposed connector under: the user's own when the project has a namespace. */
export const ownConnectorId = (id: string, ns = projectNamespace()) => (ns ? `${ns}.${id}` : id)
