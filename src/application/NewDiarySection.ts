import { MarkdownDocumentCache } from './MarkdownDocumentCache'
const documents = new MarkdownDocumentCache(8)
/** At least two empty source lines; preserve the complete existing prefix. */
export function appendEmptyHeading(markdown: string): string {
  const last = documents.parse(markdown).children.at(-1)
  if (last?.type === 'heading' && last.depth === 2 && last.children.length === 0) return markdown
  const newline = markdown.includes('\r\n') ? '\r\n' : '\n'
  const trailing = (markdown.match(/(?:\r?\n)*$/)?.[0].match(/\n/g) ?? []).length
  const candidate = markdown + newline.repeat(Math.max(0, 3 - trailing)) + '##' + newline
  const heading = documents.parse(candidate).children.at(-1)
  if (heading?.type !== 'heading' || heading.depth !== 2 || heading.children.length)
    throw new Error('正文末尾有未闭合的代码或HTML块，请先完成该段内容')
  return candidate
}
