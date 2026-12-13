import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import { captureAnchor, locateAnchor, type AnchorProjection } from '@/application/EchoAnchor'
import type { Anchor } from '@/domain/Footprints'

export interface EditorMarker {
  id: string
  anchor: Anchor
}
interface Entry extends EditorMarker {
  range: { from: number; to: number } | null
}
interface Configuration {
  markers: readonly EditorMarker[]
  revision: string
  visible: boolean
  onOpen: (ids: string[]) => void
}
interface MarkerState {
  configuration: Configuration | null
  entries: Entry[]
  highlight: { from: number; to: number } | null
  decorations: DecorationSet
}

const key = new PluginKey<MarkerState>('diary-echo-markers')
type Meta = { configure: Configuration } | { highlight: MarkerState['highlight'] }
const empty: MarkerState = {
  configuration: null,
  entries: [],
  highlight: null,
  decorations: DecorationSet.empty,
}

export function projectText(doc: ProseNode): AnchorProjection {
  const positions: number[] = []
  let text = ''
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    if (text) {
      text += '\n'
      positions.push(pos)
    }
    node.descendants((child, offset) => {
      const value = child.isText
        ? child.text!.replace(/\u00a0/g, ' ')
        : child.type.name === 'hardbreak' || child.type.name === 'hard_break'
          ? '\n'
          : ''
      text += value
      for (let index = 0; index < value.length; index++) positions.push(pos + 1 + offset + index)
    })
    return false
  })
  return { text, positions }
}

export function echoPlugin() {
  return new Plugin({
    key,
    state: {
      init: () => empty,
      apply(transaction, previous) {
        const meta = transaction.getMeta(key) as Meta | undefined
        if (!meta && !transaction.docChanged) return previous
        const configuration = meta && 'configure' in meta ? meta.configure : previous.configuration
        const projection = projectText(transaction.doc)
        const markers = (configuration?.markers ?? []).map((marker): Entry => {
          const old = previous.entries.find(
            (entry) => entry.id === marker.id && entry.anchor === marker.anchor,
          )?.range
          if (old) {
            const from = transaction.mapping.map(old.from, 1)
            const to = transaction.mapping.map(old.to, -1)
            if (captureAnchor(projection, from, to, '')?.quote === marker.anchor.quote)
              return { ...marker, range: { from, to } }
          }
          return {
            ...marker,
            range: locateAnchor(
              projection,
              marker.anchor,
              transaction.docChanged ? '' : (configuration?.revision ?? ''),
            ),
          }
        })
        const requested = meta && 'highlight' in meta ? meta.highlight : previous.highlight
        const highlight = transaction.docChanged ? null : requested
        const decorations: Decoration[] = []
        if (highlight)
          decorations.push(
            Decoration.inline(highlight.from, highlight.to, { class: 'echo-anchor-highlight' }),
          )
        if (configuration?.visible) {
          const groups = new Map<number, string[]>()
          for (const marker of markers) {
            if (!marker.range) continue
            const at = transaction.doc.resolve(marker.range.to)
            const position = at.depth ? at.before(at.depth) : marker.range.from
            const ids = groups.get(position) ?? []
            ids.push(marker.id)
            groups.set(position, ids)
          }
          transaction.doc.descendants((node, pos) => {
            const ids = groups.get(pos)
            if (!ids || !node.isTextblock) return true
            decorations.push(
              Decoration.widget(
                pos + node.nodeSize - 1,
                () => {
                  const button = document.createElement('button')
                  button.type = 'button'
                  button.contentEditable = 'false'
                  button.className = 'echo-anchor-bubble'
                  button.title = button.ariaLabel = `查看 ${ids.length} 条段落回响`
                  button.textContent = ids.length > 1 ? String(ids.length) : '↪'
                  button.addEventListener('mousedown', (event) => event.preventDefault())
                  button.addEventListener('click', (event) => {
                    event.stopPropagation()
                    configuration.onOpen(ids)
                  })
                  return button
                },
                { key: ids.join(','), side: 1, ignoreSelection: true, stopEvent: () => true },
              ),
            )
            decorations.push(
              Decoration.node(pos, pos + node.nodeSize, { class: 'echo-anchor-paragraph' }),
            )
            return false
          })
        }
        return {
          configuration,
          entries: markers,
          highlight,
          decorations: DecorationSet.create(transaction.doc, decorations),
        }
      },
    },
    props: { decorations: (state) => key.getState(state)?.decorations },
  })
}

export function configureEcho(view: EditorView, configuration: Configuration) {
  view.dispatch(
    view.state.tr.setMeta(key, { configure: configuration }).setMeta('addToHistory', false),
  )
}
export function selectedAnchor(view: EditorView, revision: string) {
  const selection = view.dom.ownerDocument.getSelection()
  let { from, to } = view.state.selection
  if (
    selection &&
    !selection.isCollapsed &&
    view.dom.contains(selection.anchorNode) &&
    view.dom.contains(selection.focusNode)
  ) {
    try {
      const a = view.posAtDOM(selection.anchorNode!, selection.anchorOffset)
      const b = view.posAtDOM(selection.focusNode!, selection.focusOffset)
      from = Math.min(a, b)
      to = Math.max(a, b)
    } catch {
      // The state selection remains authoritative when detached DOM cannot be mapped.
    }
  }
  return from === to ? null : captureAnchor(projectText(view.state.doc), from, to, revision)
}

function rangeFor(view: EditorView, anchor: Anchor) {
  const state = key.getState(view.state)
  const tracked = state?.entries.find((entry) => entry.anchor === anchor)
  return tracked ? tracked.range : locateAnchor(projectText(view.state.doc), anchor, '')
}
export function hasEchoAnchor(view: EditorView, anchor: Anchor) {
  return rangeFor(view, anchor) !== null
}
export function revealEchoAnchor(view: EditorView, anchor: Anchor) {
  const range = rangeFor(view, anchor)
  if (!range) return false
  view.dispatch(
    view.state.tr
      .setSelection(TextSelection.create(view.state.doc, range.from))
      .setMeta(key, { highlight: range })
      .setMeta('addToHistory', false)
      .scrollIntoView(),
  )
  view.focus()
  setTimeout(() => {
    if (!view.isDestroyed && key.getState(view.state)?.highlight === range)
      view.dispatch(view.state.tr.setMeta(key, { highlight: null }).setMeta('addToHistory', false))
  }, 1500)
  return true
}
