import type { ReactNode } from 'react'
export function Alert({
  children,
  variant = 'info',
  className,
}: {
  children: ReactNode
  variant?: 'info' | 'error' | 'success'
  className?: string
}) {
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      className={['ui-alert', className].filter(Boolean).join(' ')}
      role={variant === 'error' ? 'alert' : 'status'}
    >
      {children}
    </div>
  )
}
