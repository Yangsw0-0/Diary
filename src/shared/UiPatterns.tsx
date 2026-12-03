import type { ReactNode } from 'react'
export function PageToolbar({
  title,
  description,
  actions,
}: {
  title?: string | undefined
  description?: string
  actions?: ReactNode
}) {
  return (
    <header className="ui-page-toolbar">
      <div>
        {title && <h1>{title}</h1>}
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="ui-toolbar-actions">{actions}</div>}
    </header>
  )
}
export function SettingsRow({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="ui-settings-row">
      <div>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </div>
      <div className="ui-settings-controls">{children}</div>
    </section>
  )
}
