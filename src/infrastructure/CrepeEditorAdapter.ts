import {
  echoPlugin,
  selectedAnchor,
  configureEcho,
  revealEchoAnchor,
  hasEchoAnchor,
  type EditorMarker,
} from './EchoEditorPlugin'
import type { Anchor } from '@/domain/Footprints'
import { TypewriterController } from './TypewriterController'
import { Plugin } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'
import type { EditorAdapter } from '@/application/EditorAdapter'
import { TagName } from '@/domain/TagName'
import type { TagCompletion } from '@/application/TagCompletion'
import { createTagCompletionPlugin } from './TagCompletionPlugin'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection, Selection } from '@milkdown/kit/prose/state'

interface AttachmentHooks {
  readonly onUpload?: (file: File) => Promise<string>
  readonly previewUrl?: (url: string) => Promise<string>
}

/** Keeps Milkdown's lifecycle and listener API outside the React view. */
export class CrepeEditorAdapter implements EditorAdapter {
  private editor: import('@milkdown/crepe').Crepe | null = null
  private root: HTMLElement | null = null
  private insertAction: typeof import('@milkdown/kit/utils').insert | null = null
  private readonly previewUrls = new Set<string>()
  private readonly previewCache = new Map<string, Promise<string>>()
  private previewEpoch = 0
  private documentVersion = 0
  private deliveredVersion = 0
  private typewriterEnabled = false
  private typewriter: TypewriterController | null = null
  private readonly attachments: AttachmentHooks
  private readonly completion: TagCompletion | null

  constructor(attachments: AttachmentHooks = {}, completion: TagCompletion | null = null) {
    this.attachments = attachments
    this.completion = completion
  }

  async mount(
    root: HTMLElement,
    markdown: string,
    onChange: (markdown: string) => void,
  ): Promise<void> {
    const previewEpoch = ++this.previewEpoch
    const [{ Crepe, CrepeFeature }, { insert }] = await Promise.all([
      import('@milkdown/crepe'),
      import('@milkdown/kit/utils'),
    ])
    const editor = new Crepe({
      root,
      defaultValue: markdown,
      featureConfigs: {
        [CrepeFeature.BlockEdit]: {
          blockHandle: {
            getOffset: () => 4,
            getPlacement: () => 'left-start',
          },
        },
        [CrepeFeature.ImageBlock]: {
          ...(this.attachments.onUpload ? { onUpload: this.attachments.onUpload } : {}),
          ...(this.attachments.previewUrl
            ? {
                proxyDomURL: async (url: string) => {
                  const cached = this.previewCache.get(url)
                  if (cached) return cached
                  const pending = this.attachments.previewUrl!(url)
                    .then((resolved) => {
                      if (resolved.startsWith('blob:')) {
                        if (previewEpoch === this.previewEpoch) this.previewUrls.add(resolved)
                        else URL.revokeObjectURL(resolved)
                      }
                      return resolved
                    })
                    .catch((reason: unknown) => {
                      this.previewCache.delete(url)
                      throw reason
                    })
                  this.previewCache.set(url, pending)
                  return pending
                },
              }
            : {}),
        },
      },
    })
    editor.editor.use(
      $prose(
        () =>
          new Plugin({
            props: {
              handleScrollToSelection: () => {
                if (!this.typewriter?.active) return false
                this.typewriter.follow()
                return true
              },
            },
            view: (view) => {
              const viewport = root.closest<HTMLElement>('.module-content')
              const container = root.closest<HTMLElement>('.diary-crepe-container')
              const controller =
                viewport && container ? new TypewriterController(view, viewport, container) : null
              this.typewriter = controller
              controller?.setEnabled(this.typewriterEnabled)
              return {
                update: (next, previous) => {
                  if (!next.state.doc.eq(previous.doc)) this.documentVersion++
                  if (
                    !next.state.selection.eq(previous.selection) ||
                    !next.state.doc.eq(previous.doc)
                  )
                    controller?.follow()
                },
                destroy: () => {
                  controller?.destroy()
                  if (this.typewriter === controller) this.typewriter = null
                },
              }
            },
          }),
      ),
    )
    editor.editor.use($prose(echoPlugin))
    if (this.completion) editor.editor.use(createTagCompletionPlugin(this.completion))
    editor.on((listener) => {
      listener.markdownUpdated((_ctx, next, previous) => {
        this.deliveredVersion = this.documentVersion
        if (next !== previous) onChange(next)
      })
    })
    try {
      await editor.create()
      this.documentVersion = this.deliveredVersion = 0
      this.editor = editor
      this.root = root
      this.insertAction = insert
    } catch (reason) {
      await editor.destroy()
      throw reason
    }
  }

  setTypewriter(enabled: boolean): void {
    this.typewriterEnabled = enabled
    this.typewriter?.setEnabled(enabled)
  }

  setReadonly(value: boolean): void {
    this.editor?.setReadonly(value)
  }

  focusSection(key: string, ordinal: number): boolean {
    if (!this.root) return false
    const headings = [...this.root.querySelectorAll<HTMLElement>('.ProseMirror > h2')].filter(
      (heading) => TagName.parse(heading.textContent ?? '')?.key === key,
    )
    const target = headings[ordinal]
    if (!target) return false
    this.editor?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      let matched = 0,
        position: number | null = null
      view.state.doc.forEach((node, offset) => {
        if (
          node.type.name === 'heading' &&
          node.attrs.level === 2 &&
          TagName.parse(node.textContent)?.key === key
        ) {
          if (matched++ === ordinal) position = offset + node.nodeSize
        }
      })
      if (position !== null)
        view.dispatch(
          view.state.tr.setSelection(
            Selection.near(
              view.state.doc.resolve(Math.min(view.state.doc.content.size, position)),
              1,
            ),
          ),
        )
      view.focus()
    })
    if (this.typewriter?.active) this.typewriter.follow()
    else target.scrollIntoView({ block: 'start' })
    return true
  }

  focusEdge(edge: 'start' | 'end'): void {
    this.editor?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      const selection =
        edge === 'end' ? Selection.atEnd(view.state.doc) : Selection.atStart(view.state.doc)
      view.dispatch(view.state.tr.setSelection(selection))
      view.dom.focus({ preventScroll: true })
    })
  }

  capturePendingMarkdown(): string | null {
    return this.documentVersion === this.deliveredVersion ? null : this.getMarkdown()
  }
  focusLastEmptyHeading(): boolean {
    let found = false
    this.editor?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      let position: number | null = null
      view.state.doc.forEach((node, offset) => {
        if (node.type.name === 'heading' && node.attrs.level === 2 && !node.textContent)
          position = offset + 1
      })
      if (position === null) return
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, position)).scrollIntoView(),
      )
      view.focus()
      found = true
      this.typewriter?.follow()
    })
    return found
  }
  getMarkdown(): string {
    if (!this.editor) throw new Error('编辑器尚未启动')
    return this.editor.getMarkdown()
  }

  selectedAnchor(revision: string) {
    return (
      this.editor?.editor.action((ctx) => selectedAnchor(ctx.get(editorViewCtx), revision)) ?? null
    )
  }

  configureEcho(
    markers: readonly EditorMarker[],
    revision: string,
    visible: boolean,
    onOpen: (ids: string[]) => void,
  ) {
    this.editor?.editor.action((ctx) =>
      configureEcho(ctx.get(editorViewCtx), { markers, revision, visible, onOpen }),
    )
  }

  hasAnchor(anchor: Anchor) {
    return (
      this.editor?.editor.action((ctx) => hasEchoAnchor(ctx.get(editorViewCtx), anchor)) ?? false
    )
  }

  revealAnchor(anchor: Anchor) {
    return (
      this.editor?.editor.action((ctx) => revealEchoAnchor(ctx.get(editorViewCtx), anchor)) ?? false
    )
  }

  placeCursorAt(x: number, y: number): boolean {
    if (!this.editor) return false
    let placed = false
    this.editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx)
      const position = view.posAtCoords({ left: x, top: y })?.pos
      if (position === undefined) return
      view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(position))))
      view.focus()
      placed = true
    })
    return placed
  }

  insertMarkdown(markdown: string): void {
    if (!this.editor || !this.insertAction) throw new Error('编辑器尚未启动')
    this.editor.editor.action(this.insertAction(markdown))
  }

  async destroy(): Promise<void> {
    this.previewEpoch += 1
    const editor = this.editor
    this.editor = null
    this.root = null
    this.insertAction = null
    for (const url of this.previewUrls) URL.revokeObjectURL(url)
    this.previewUrls.clear()
    this.previewCache.clear()
    if (editor) await editor.destroy()
  }
}
