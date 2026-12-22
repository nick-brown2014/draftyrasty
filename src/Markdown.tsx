import Markdown from 'react-markdown'
import { Link } from 'react-router'
import remarkGfm from 'remark-gfm'

interface HtmlNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HtmlNode[]
}

function element(tagName: string, children: HtmlNode[], properties = {}): HtmlNode {
  return { type: 'element', tagName, properties, children }
}

function text(value: string): HtmlNode {
  return { type: 'text', value }
}

function headingText(node: HtmlNode): string {
  return node.value ?? node.children?.map(headingText).join('') ?? ''
}

export function contentsPlugin() {
  return (tree: HtmlNode) => {
    const used = new Set<string>()
    const entries = (tree.children ?? []).flatMap((node) => {
      if (node.type !== 'element' || !/^h[1-6]$/.test(node.tagName ?? '')) return []
      const label = headingText(node)
      const base = label.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-') || 'section'
      let id = base
      for (let suffix = 2; used.has(id); suffix++) id = `${base}-${suffix}`
      used.add(id)
      node.properties = { ...node.properties, id }
      return element('li', [element('a', [text(label)], { href: `#${id}` })], {
        className: [`toc-${node.tagName}`],
      })
    })
    if (!entries.length) return
    tree.children?.unshift(element('nav', [
      element('p', [text('On this page')], { className: ['eyebrow'] }),
      element('ul', entries),
    ], { className: ['toc'], ariaLabel: 'Table of contents' }))
  }
}

export function LeagueMarkdown({ children, contents = false }: { children: string; contents?: boolean }) {
  return <div className="prose">
    <Markdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={contents ? [contentsPlugin] : []}
      components={{
        a: ({ href, children, ...props }) =>
          href?.startsWith('/') && !href.startsWith('//')
            ? <Link to={href}>{children}</Link>
            : <a href={href} title={props.title}>{children}</a>,
      }}
    >{children}</Markdown>
  </div>
}
