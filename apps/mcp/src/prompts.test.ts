import { PROMPTS } from "@bodash/core"
import { describe, expect, it } from "vitest"

// The server registers every prompt with the arguments PROMPTS declares (slash commands and the get_prompt tool's description).
describe("prompt arguments", () => {
  it("create-view takes blocks and kinds (props of picked blocks, fields of declared entity kinds)", () => {
    expect(PROMPTS.find((p) => p.name === "create-view")?.args?.map((a) => a.name)).toEqual(["blocks", "kinds"])
  })
})
