import type { Anchor } from '@/domain/Footprints'

export interface AnchorProjection {
  readonly text: string
  readonly positions: readonly number[]
}
const CONTEXT = 48
const MAX_QUOTE = 24_000

export function captureAnchor(
  projection: AnchorProjection,
  from: number,
  to: number,
  revision: string,
): Anchor | null {
  const low = projection.positions.findIndex((position) => position >= from)
  const high = projection.positions.findIndex((position) => position >= to)
  const end = high < 0 ? projection.text.length : high
  if (low < 0 || end <= low || end - low > MAX_QUOTE) return null
  const quote = projection.text.slice(low, end)
  if (!quote.trim()) return null
  return {
    quote,
    before: projection.text.slice(Math.max(0, low - CONTEXT), low),
    after: projection.text.slice(end, end + CONTEXT),
    from,
    to,
    revision,
    repeated: projection.text.indexOf(quote) !== projection.text.lastIndexOf(quote),
  }
}

export function locateAnchor(
  projection: AnchorProjection,
  anchor: Anchor,
  revision: string,
): { from: number; to: number } | null {
  const { text, positions } = projection
  const candidates: { from: number; to: number; context: number }[] = []
  let offset = text.indexOf(anchor.quote)
  while (offset >= 0) {
    const end = offset + anchor.quote.length
    const from = positions[offset]
    const to = positions[end - 1] === undefined ? undefined : positions[end - 1]! + 1
    if (from !== undefined && to !== undefined) {
      const left = text.slice(Math.max(0, offset - anchor.before.length), offset)
      const right = text.slice(end, end + anchor.after.length)
      const context =
        (left === anchor.before ? Math.min(16, left.length) : 0) +
        (right === anchor.after ? Math.min(16, right.length) : 0)
      candidates.push({ from, to, context })
    }
    if (candidates.length > 200) return null
    offset = text.indexOf(anchor.quote, offset + 1)
  }
  if (revision && revision === anchor.revision) {
    const same = candidates.find(
      (candidate) => candidate.from === anchor.from && candidate.to === anchor.to,
    )
    if (same) return same
  }
  if (candidates.length === 1)
    return !anchor.repeated || candidates[0]!.context >= 8 ? candidates[0]! : null
  candidates.sort((a, b) => b.context - a.context)
  const first = candidates[0]
  return first && first.context >= 8 && first.context > candidates[1]!.context ? first : null
}
