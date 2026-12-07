/**
 * Descriptions written for the AI agent (block and prompt descriptions), shown to people:
 * `code` spans become <code>, and `summaryOf` keeps the first clause for a list row.
 */
export function AiText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code key={i} className="font-mono text-[0.9em]">{part.slice(1, -1)}</code>
        ) : (
          part
        ),
      )}
    </>
  )
}

/** The first sentence or clause (up to ". ", ": " or " — "), without its closing punctuation. */
export function summaryOf(text: string): string {
  const m = /^(.+?)(?:\.\s|:\s|\s—\s|\.$)/s.exec(text)
  return (m?.[1] ?? text).trim()
}
