const escapeText = (text: string) => text.replace(/[\\`*_\[\]]/g, '\\$&')
const safeHref = (value: string) => {
  try {
    const url = new URL(value)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol)
      ? url.href.replace(/[()]/g, (c) => encodeURIComponent(c))
      : ''
  } catch {
    return ''
  }
}

/** Convert only the rich clipboard structures the renderer supports. */
export function clipboardMarkdown(plain: string, html: string, markdown: string): string | null {
  if (markdown) return markdown
  if (!html || /^\s*(?:#{1,6} |[-*+] |\d+\. |```|> |\| )/m.test(plain)) return null
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc.body.querySelector('b,strong,i,em,h1,h2,h3,h4,h5,h6,a,ul,ol,blockquote,pre,code,table'))
    return plain ? null : doc.body.textContent
  const render = (node: Node, depth = 0): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeText(node.textContent ?? '')
    if (!(node instanceof Element) || depth > 24) return ''
    if (node.matches('script,style,template,object,svg,iframe,form')) return ''
    const children = () => [...node.childNodes].map((child) => render(child, depth + 1)).join('')
    const tag = node.tagName
    if (tag === 'IMG') return (node.getAttribute('alt') ?? '').trim()
    if (tag === 'BR') return '  \n'
    if (tag === 'PRE') {
      const content = node.textContent ?? ''
      const fence = '`'.repeat(
        Math.max(3, ...(content.match(/`+/g) ?? []).map((run) => run.length + 1)),
      )
      return '\n\n' + fence + '\n' + content.trimEnd() + '\n' + fence + '\n\n'
    }
    if (tag === 'UL' || tag === 'OL')
      return (
        '\n' +
        [...node.children]
          .filter((child) => child.tagName === 'LI')
          .map(
            (child, index) =>
              `${tag === 'UL' ? '-' : `${index + 1}.`} ${render(child, depth + 1)
                .trim()
                .replace(/\n/g, '\n   ')}`,
          )
          .join('\n') +
        '\n\n'
      )
    if (tag === 'TABLE') {
      const rows = [...node.querySelectorAll('tr')].slice(0, 200).map((row) =>
        [...row.children].map((cell) =>
          render(cell, depth + 1)
            .trim()
            .replace(/\s+/g, ' ')
            .replaceAll('|', '\\|'),
        ),
      )
      const width = rows[0]?.length ?? 0
      if (!width) return ''
      const row = (cells: string[]) =>
        '| ' + Array.from({ length: width }, (_, index) => cells[index] ?? '').join(' | ') + ' |'
      return (
        '\n\n' +
        [
          row(rows[0]!),
          row(Array.from({ length: width }, () => '---')),
          ...rows.slice(1).map(row),
        ].join('\n') +
        '\n\n'
      )
    }
    const content = children()
    if (/^H[1-6]$/.test(tag))
      return '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + content.trim() + '\n\n'
    if (tag === 'P' || tag === 'DIV') return content.trim() + '\n\n'
    if (tag === 'B' || tag === 'STRONG') return '**' + content.trim() + '**'
    if (tag === 'I' || tag === 'EM') return '*' + content.trim() + '*'
    if (tag === 'CODE') return '`' + (node.textContent ?? '').replaceAll('`', '') + '`'
    if (tag === 'BLOCKQUOTE')
      return (
        '\n\n' +
        content
          .trim()
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n') +
        '\n\n'
      )
    if (tag === 'A') {
      const href = safeHref(node.getAttribute('href') ?? '')
      return href ? `[${content}](${href})` : content
    }
    return content
  }
  return (
    [...doc.body.childNodes]
      .map((node) => render(node))
      .join('')
      .trim() || null
  )
}
