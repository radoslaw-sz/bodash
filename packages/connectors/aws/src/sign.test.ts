import { describe, expect, it } from "vitest"
import { signRequest } from "./sign"

// AWS's public SigV4 test suite, case `get-vanilla` (the docs publish no vector of their own).
const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", region: "us-east-1", service: "service" }
const now = new Date("2015-08-30T12:36:00Z")

describe("signRequest", () => {
  it("matches the AWS test vector get-vanilla", () => {
    const h = signRequest({ ...creds, method: "GET", url: new URL("https://example.amazonaws.com/"), headers: {}, body: "", now })
    expect(h["x-amz-date"]).toBe("20150830T123600Z")
    expect(h.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    )
  })

  it("signs the extra headers sorted, and the session token", () => {
    const h = signRequest({ ...creds, method: "POST", url: new URL("https://codepipeline.eu-west-1.amazonaws.com/"), headers: { "X-Amz-Target": "CodePipeline_20150709.ListPipelines", "Content-Type": "application/x-amz-json-1.1" }, body: "{}", now, sessionToken: "tok" })
    expect(h.authorization).toContain("SignedHeaders=content-type;host;x-amz-date;x-amz-security-token;x-amz-target,")
    expect(h["x-amz-security-token"]).toBe("tok")
    expect(h.host).toBeUndefined()
  })

  it("depends on the body, the region and the secret", () => {
    const sig = (over: Partial<Parameters<typeof signRequest>[0]>) => signRequest({ ...creds, method: "POST", url: new URL("https://ecs.us-east-1.amazonaws.com/"), headers: {}, body: "{}", now, ...over }).authorization
    const base = sig({})
    expect(sig({ body: '{"a":1}' })).not.toBe(base)
    expect(sig({ region: "eu-west-1" })).not.toBe(base)
    expect(sig({ secretAccessKey: "other" })).not.toBe(base)
    expect(sig({})).toBe(base)
  })
})
