export const defaultSparkColors = [
  '#f3e8bd',
  '#dcebd9',
  '#e9def1',
  '#f4dce1',
  '#dceaf5',
  '#ece7dd',
] as const
export class SparkPalette {
  private colors: readonly string[] = [...defaultSparkColors]
  private listeners = new Set<() => void>()
  private storage: Storage
  constructor(storage: Storage) {
    this.storage = storage
    try {
      const value: unknown = JSON.parse(storage.getItem('diary.sparkColors.v1') ?? 'null')
      if (
        Array.isArray(value) &&
        value.length === 6 &&
        value.every((c) => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c))
      )
        this.colors = value
    } catch {
      /* defaults */
    }
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getSnapshot = () => this.colors
  setColor(index: number, color: string) {
    if (!Number.isInteger(index) || index < 0 || index > 5 || !/^#[\da-f]{6}$/i.test(color))
      throw Error('便签背景颜色无效')
    const next = [...this.colors]
    next[index] = color
    this.storage.setItem('diary.sparkColors.v1', JSON.stringify(next))
    this.colors = next
    this.listeners.forEach((f) => f())
  }
}
