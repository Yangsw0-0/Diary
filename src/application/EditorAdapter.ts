/** Editing surface contract; scrolling of the surrounding panel belongs to AppShell. */
export interface EditorAdapter {
  mount(root: HTMLElement, markdown: string, onChange: (markdown: string) => void): Promise<void>
  getMarkdown(): string
  capturePendingMarkdown?(): string | null
  focusLastEmptyHeading?(): boolean
  setReadonly(value: boolean): void
  setTypewriter?(enabled: boolean): void
  focusSection(key: string, ordinal: number): boolean
  focusEdge?(edge: 'start' | 'end'): void
  placeCursorAt(x: number, y: number): boolean
  insertMarkdown(markdown: string): void
  destroy(): Promise<void>
}
