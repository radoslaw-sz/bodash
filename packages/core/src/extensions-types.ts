/** The part of a block definition the extension loader needs (core does not depend on React or the blocks package). */
export interface BlockDefinitionLike {
  manifest: { id: string; renamedFrom?: readonly string[] }
}
