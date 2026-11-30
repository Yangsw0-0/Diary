export interface FontChoices {
  readonly ui: string
  readonly content: string
}
export const fontFallbacks = {
  ui: '"Geist Variable", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  content: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
}
export const builtinFonts: Record<string, { name: string; css: string }> = {
  default: { name: '默认', css: '' },
  sans: { name: '系统无衬线', css: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif' },
  serif: { name: '系统衬线', css: '"Songti SC", "Noto Serif CJK SC", Georgia, serif' },
  mono: { name: '系统等宽', css: 'ui-monospace, "SFMono-Regular", "PingFang SC", monospace' },
}
export class FontPreferences {
  static readonly key = 'diary.fonts.v1'
  static load(storage: Pick<Storage, 'getItem'>): FontChoices {
    try {
      const v = JSON.parse(storage.getItem(this.key) ?? '{}')
      return {
        ui: typeof v.ui === 'string' ? v.ui : 'default',
        content: typeof v.content === 'string' ? v.content : 'default',
      }
    } catch {
      return { ui: 'default', content: 'default' }
    }
  }
  static save(storage: Pick<Storage, 'setItem'>, choices: FontChoices) {
    storage.setItem(this.key, JSON.stringify(choices))
  }
}
