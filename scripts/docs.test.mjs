import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
test('documentation links and release index remain navigable', () => {
  const index = readFileSync('docs/releases/README.md', 'utf8')
  const pages = [
    'README.md',
    ...readdirSync('docs', { recursive: true })
      .filter((p) => p.endsWith('.md') && !p.includes('Prompt.md') && !p.startsWith('design/'))
      .map((p) => join('docs', p)),
  ]
  for (const page of pages) {
    if (/Release-\d/.test(page)) assert.ok(index.includes(page.split(/[\\/]/).pop()), page)
    const text = readFileSync(page, 'utf8')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`\n]+`/g, '')
    for (const [, target] of text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (!target.includes(':') && !target.includes('<'))
        assert.ok(existsSync(join(dirname(page), target)), page + ' → ' + target)
    }
  }
})
