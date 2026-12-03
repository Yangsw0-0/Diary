import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
export function ActionMenu({
  x,
  y,
  onClose,
  children,
}: {
  x: number
  y: number
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null),
    [position, setPosition] = useState({ x, y })
  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const element = ref.current
    if (!element) return
    const box = element.getBoundingClientRect()
    setPosition({
      x: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)),
    })
    element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const dismiss = (event: PointerEvent) => {
      if (!element.contains(event.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', dismiss)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      previous?.focus()
    }
  }, [x, y, onClose])
  return createPortal(
    <div
      ref={ref}
      className="diary-context-menu"
      role="menu"
      style={{ left: position.x, top: position.y }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose()
          return
        }
        const items = Array.from(
            ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
          ),
          current = items.indexOf(document.activeElement as HTMLButtonElement)
        if (
          event.key === 'ArrowDown' ||
          event.key === 'ArrowUp' ||
          event.key === 'Home' ||
          event.key === 'End'
        ) {
          event.preventDefault()
          items[
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          ]?.focus()
        }
        if (event.key === 'Tab') onClose()
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
