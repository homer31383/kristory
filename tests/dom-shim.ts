/**
 * Just enough DOM for sectionRich() in Node: DOMParser for the simple HTML
 * the fixtures use (p, br, strong, em, b, i and text), and Node's node types.
 * Import it first. Not a general HTML parser.
 */
interface ShimNode {
  nodeType: number
  tagName?: string
  data?: string
  childNodes: ShimNode[]
}

function parse(html: string): ShimNode {
  const root: ShimNode = { nodeType: 1, tagName: 'BODY', childNodes: [] }
  const stack = [root]
  const re = /<\s*(\/)?\s*([a-zA-Z]+)[^>]*?(\/)?\s*>|([^<]+)/g
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const top = stack[stack.length - 1]
    if (m[4] !== undefined) {
      const data = m[4].replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
      top.childNodes.push({ nodeType: 3, data, childNodes: [] })
    } else if (m[1]) {
      const tag = m[2].toUpperCase()
      const at = stack.map((n) => n.tagName).lastIndexOf(tag)
      if (at > 0) stack.length = at
    } else {
      const node: ShimNode = { nodeType: 1, tagName: m[2].toUpperCase(), childNodes: [] }
      top.childNodes.push(node)
      if (node.tagName !== 'BR' && !m[3]) stack.push(node)
    }
  }
  return root
}

const g = globalThis as Record<string, unknown>
if (!g.DOMParser) {
  g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 }
  g.DOMParser = class {
    parseFromString(html: string) {
      return { body: parse(html) }
    }
  }
}
