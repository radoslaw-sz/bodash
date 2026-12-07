// The block contract lives in the SDK; built-in blocks use it like any extension does (so the SDK cannot drift from what they need).
export { defineBlock, type BlockDefinition, type BlockEnv, type BlockInput, type BlockRenderProps } from "@bodash-app/sdk"
