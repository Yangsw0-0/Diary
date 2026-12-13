import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import math from 'remark-math'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { openExternalLink } from '@/infrastructure/openExternalLink'

export function EchoMarkdown({ body }: { body: string }) {
  return (
    <div className="echo-markdown">
      <Markdown
        remarkPlugins={[gfm, math]}
        skipHtml
        components={{
          img: ({ alt }) => <span>{alt ? `[图片：${alt}]` : '[图片]'}</span>,
          a: ({ href, children }) =>
            href ? (
              <a
                href={href}
                onClick={(event) => {
                  event.preventDefault()
                  void openExternalLink(href).catch(() => {})
                }}
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          table: ({ children }) => (
            <div className="echo-table-scroll">
              <table>{children}</table>
            </div>
          ),
          code: ({ className, children }) => {
            if (!className?.includes('language-math'))
              return <code className={className}>{children}</code>
            const output = katex.renderToString(String(children).trim(), {
              throwOnError: false,
              displayMode: className.includes('math-display'),
              trust: false,
            })
            return <span dangerouslySetInnerHTML={{ __html: output }} />
          },
        }}
      >
        {body}
      </Markdown>
    </div>
  )
}
