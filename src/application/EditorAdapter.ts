import type { Anchor } from '@/domain/Footprints'
import type { EditorMarker } from '@/infrastructure/EchoEditorPlugin'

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
  selectedAnchor?(revision: string): Anchor | null
  configureEcho?(
    markers: readonly EditorMarker[],
    revision: string,
    visible: boolean,
    onOpen: (ids: string[]) => void,
  ): void
  hasAnchor?(anchor: Anchor): boolean
  revealAnchor?(anchor: Anchor): boolean
  placeCursorAt(x: number, y: number): boolean
  insertMarkdown(markdown: string): void
  destroy(): Promise<void>
}
