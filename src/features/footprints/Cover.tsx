import { useEffect, useRef, useState } from 'react'
import { readImage } from '@/infrastructure/FootprintImages'

export function Cover({
  root,
  name,
  reference,
  full = false,
}: {
  root: string
  name: string
  reference: string
  full?: boolean
}) {
  const element = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(full)
  const [src, setSrc] = useState<{ reference: string; url: string } | null>(null)
  useEffect(() => {
    if (!element.current || visible) return
    if (!globalThis.IntersectionObserver) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '160px' },
    )
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    if (!reference || !visible) return
    let live = true
    let url = ''
    void readImage(root, reference, full)
      .then((next) => {
        if (!live) {
          URL.revokeObjectURL(next)
          return
        }
        url = next
        setSrc({ reference, url })
      })
      .catch(() => {})
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [root, reference, visible, full])
  return (
    <span ref={element} className={'foot-cover' + (full ? ' full' : '')}>
      {reference && src?.reference === reference ? (
        <img src={src.url} alt={name + '的封面'} onError={() => setSrc(null)} />
      ) : (
        <span>{name}</span>
      )}
    </span>
  )
}
