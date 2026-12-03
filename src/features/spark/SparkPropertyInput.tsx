import { Input, NativeSelect } from '@/components/ui/form-controls'
import type { SparkProperty } from '@/domain/Spark'
import { validPropertyValue } from '@/domain/Spark'
import { Button } from '@/components/ui/button'
export function SparkPropertyInput({
  property,
  onChange,
  onPreserve,
  disabled,
}: {
  property: SparkProperty
  onChange: (value: string) => void
  onPreserve: () => void
  disabled: boolean
}) {
  const p = property,
    valid = validPropertyValue(p),
    label = `属性值 ${p.name}`
  return (
    <div className="spark-property-value">
      {!valid && (
        <div role="status" className="spark-invalid">
          <p>原值“{p.value}”不符合当前类型，仍完整保留。选择新值会替换原值，或先保留为文本。</p>
          <Button variant="outline" size="sm" disabled={disabled} onClick={onPreserve}>
            保留为文本
          </Button>
        </div>
      )}
      {p.type === 'list' || (p.type === 'color' && p.options.length) ? (
        <NativeSelect
          aria-label={label}
          value={
            p.type === 'color'
              ? (p.options.find((v) => v.toLowerCase() === p.value.toLowerCase()) ?? p.value)
              : p.value
          }
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">未填写</option>
          {!valid && <option value={p.value}>{p.value}（原值）</option>}
          {p.options.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </NativeSelect>
      ) : (
        <>
          <Input
            aria-label={label}
            disabled={disabled}
            type={p.type === 'date' ? 'date' : p.type === 'color' ? 'color' : 'text'}
            value={
              p.type === 'color'
                ? valid && p.value
                  ? p.value
                  : '#808080'
                : valid
                  ? p.value
                  : p.type === 'date'
                    ? ''
                    : p.value
            }
            maxLength={500}
            onChange={(e) => onChange(e.target.value)}
          />
          {p.type === 'color' && (
            <>
              <span>{p.value || '未填写'}</span>
              <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange('')}>
                清空
              </Button>
            </>
          )}
        </>
      )}
    </div>
  )
}
