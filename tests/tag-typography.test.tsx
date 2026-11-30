import { expect, it } from 'vitest'
import { render } from '@testing-library/react'
import Markdown from 'react-markdown'
import { tagMarkdown } from '@/features/tags/tagMarkdown'
it('preserves paragraph-only source indentation without adding it to plain paragraphs or breaking Markdown structure', () => {
  const source = '  普通段首\n\n　　全角段首\n\n没有缩进\n\n- 列表\n\n> 引用\n\n```js\n  code\n```'
  const { container, unmount } = render(
    <div className="tag-section-content">
      <Markdown remarkPlugins={[tagMarkdown]}>{source}</Markdown>
    </div>,
  )
  const paragraphs = container.querySelectorAll('p')
  expect(paragraphs[0]?.textContent).toBe('  普通段首')
  expect(paragraphs[1]?.textContent).toBe('　　全角段首')
  expect(paragraphs[2]?.textContent).toBe('没有缩进')
  expect(container.querySelector('li')?.textContent).toBe('列表')
  expect(container.querySelector('blockquote')?.textContent).toContain('引用')
  expect(container.querySelector('pre code')?.textContent).toBe('  code\n')
  unmount()
})
