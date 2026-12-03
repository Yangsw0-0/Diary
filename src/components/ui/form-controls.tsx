import type { ComponentProps, ReactNode } from 'react'
import { Switch as SwitchPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'
export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        ['checkbox', 'radio', 'range', 'color'].includes(props.type ?? '')
          ? 'ui-native-control'
          : 'ui-input',
        className,
      )}
      {...props}
    />
  )
}
export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn('ui-textarea', className)} {...props} />
}
export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <select data-slot="native-select" className={cn('ui-select', className)} {...props} />
}
export function Badge({ children, className, ...props }: ComponentProps<'span'>) {
  return (
    <span data-slot="badge" className={cn('ui-badge', className)} {...props}>
      {children}
    </span>
  )
}
export function Switch(props: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root data-slot="switch" className="ui-switch" {...props}>
      <SwitchPrimitive.Thumb className="ui-switch-thumb" />
    </SwitchPrimitive.Root>
  )
}
export function FieldGroup({ children }: { children: ReactNode }) {
  return (
    <div data-slot="field-group" className="ui-field-group">
      {children}
    </div>
  )
}
export function Field({
  label,
  htmlFor,
  description,
  children,
  invalid = false,
}: {
  label: string
  htmlFor?: string
  description?: string
  children: ReactNode
  invalid?: boolean
}) {
  return (
    <div data-slot="field" data-invalid={invalid || undefined} className="ui-field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {description && <p className="ui-description">{description}</p>}
    </div>
  )
}
