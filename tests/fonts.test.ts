import { afterEach, expect, it, vi } from 'vitest'
import { FontLibrary, type FontGateway, type FontLoader } from '@/application/FontLibrary'
import { FontPreferences, fontFallbacks } from '@/application/FontPreferences'
import { SparkPalette } from '@/application/SparkPalette'
const font = { id: 'a'.repeat(64) + '-74657374.ttf', name: 'test.ttf', size: 32 }
function fixture(loader: FontLoader = async () => ({}) as FontFace) {
  const gateway: FontGateway = {
    list: vi.fn(async () => [font]),
    read: vi.fn(async () => new ArrayBuffer(32)),
    import: vi.fn(async () => font),
    remove: vi.fn(async () => {}),
  }
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { add: vi.fn(), delete: vi.fn() },
  })
  window.localStorage.clear()
  return { gateway, library: new FontLibrary(gateway, window.localStorage, loader) }
}
afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})
it('separates UI/content choices, persists, falls back after removal, rejects broken loading', async () => {
  const { library: l } = fixture()
  await l.load('/test/root')
  l.select('ui', font.id)
  expect(l.css('ui')).toContain('DiaryFont_')
  expect(l.css('content')).toBe(fontFallbacks.content)
  l.select('content', 'serif')
  expect(l.css('ui')).toContain('DiaryFont_')
  expect(l.css('content')).toContain('Songti')
  expect(FontPreferences.load(window.localStorage)).toEqual({ ui: font.id, content: 'serif' })
  await l.remove(font.id)
  expect(l.getSnapshot().choices.ui).toBe('default')
  expect(l.css('content')).toContain('Songti')
  l.reset()
  const { library: broken } = fixture(async () => {
    throw Error('invalid')
  })
  await broken.load()
  expect(broken.getSnapshot().entries[0]?.loaded).toBe(false)
  expect(() => broken.select('ui', font.id)).toThrow()
  broken.reset()
})
it('checks font extension/size and browser decoding before persisting; binds root, ignores stale loads', async () => {
  const { library: l, gateway } = fixture()
  await l.load('/A')
  await expect(l.importFiles([new File(['zip'], 'package.zip')])).rejects.toThrow('ZIP')
  expect(gateway.import).not.toHaveBeenCalled()
  const file = new File(['font'], 'regular.ttf')
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(32) })
  await l.importFiles([file])
  expect(gateway.import).toHaveBeenCalledWith('regular.ttf', expect.any(Uint8Array), '/A')
  l.reset()
  const { library: invalid, gateway: bad } = fixture(async () => {
    throw Error('坏字体')
  })
  await expect(invalid.importFiles([file])).rejects.toThrow('坏字体')
  expect(bad.import).not.toHaveBeenCalled()
  invalid.reset()
})
it('updates independent background slots without changing node palette or attribute colors', () => {
  const p = new SparkPalette(window.localStorage)
  p.setColor(2, '#123456')
  expect(new SparkPalette(window.localStorage).getSnapshot()[2]).toBe('#123456')
  expect(window.localStorage.getItem('diary.nodeColors.v1')).toBeNull()
  expect(() => p.setColor(7, 'bad')).toThrow()
})

it('ignores font results after workspace reset and keeps fallback without registering stale faces', async () => {
  let finish!: (value: ArrayBuffer) => void
  const { library: l, gateway } = fixture()
  vi.mocked(gateway.read).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const pending = l.load('/old')
  await Promise.resolve()
  await Promise.resolve()
  l.reset()
  finish(new ArrayBuffer(32))
  await pending
  expect(l.getSnapshot().entries).toHaveLength(0)
  expect(document.fonts.add).not.toHaveBeenCalled()
  expect(l.css('ui')).toBe(fontFallbacks.ui)
})
