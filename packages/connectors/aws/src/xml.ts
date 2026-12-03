/** A just-enough XML reader for CloudWatch's Query-protocol responses (no attributes, no mixed content). */
export interface XmlNode {
  name: string
  text: string
  children: XmlNode[]
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m),
  )

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "#document", text: "", children: [] }
  const stack = [root]
  const token = /<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>|([^<]+)/g
  for (const m of xml.matchAll(token)) {
    const top = stack[stack.length - 1]!
    if (m[1] !== undefined) top.text += m[1]
    else if (m[5] !== undefined) top.text += unescape(m[5])
    else if (m[3]) {
      if (m[2]) {
        if (stack.length > 1) stack.pop()
      } else {
        const node: XmlNode = { name: m[3], text: "", children: [] }
        top.children.push(node)
        if (!m[4]) stack.push(node)
      }
    }
  }
  return root.children[0] ?? root
}

export const child = (n: XmlNode | undefined, name: string) => n?.children.find((c) => c.name === name)
export const text = (n: XmlNode | undefined, name: string) => child(n, name)?.text.trim() || undefined
/** The `<member>` items of a list element: `<MetricAlarms><member>…</member></MetricAlarms>`. */
export const members = (n: XmlNode | undefined, name: string) => child(n, name)?.children.filter((c) => c.name === "member") ?? []
