import { useEffect, useState, useSyncExternalStore } from 'react'
import type { SparkSession } from '@/application/SparkSession'
import { sparkTypes, type SparkDefinition, type SparkPropertyType } from '@/domain/Spark'
import { Button } from '@/components/ui/button'
import type { SettingsContentProps } from './settingsTypes'
export const typeNames = { text: '文本', date: '日期', list: '列表', color: '颜色' } as const
function DefinitionEditor({
  definition,
  session,
  onError,
}: {
  definition: SparkDefinition
  session: SparkSession
  onError: (s: string) => void
}) {
  const d = definition,
    [name, setName] = useState(d.name),
    [options, setOptions] = useState(d.options.join('\n'))
  const update = (patch: Parameters<SparkSession['updateDefinition']>[1]) => {
    try {
      session.updateDefinition(d.id, patch)
    } catch (e) {
      onError(String(e))
    }
  }
  return (
    <div className="settings-card spark-definition">
      <label>
        属性名称
        <input
          aria-label={`定义名称 ${d.name}`}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => update({ name })}
        />
      </label>
      <label>
        类型
        <select
          aria-label={`定义类型 ${d.name}`}
          value={d.type}
          onChange={(e) => {
            if (
              window.confirm(
                '更改类型会更新相关便签的输入方式。原值不转换、不删除；不兼容的值会标记，可保留为文本或重新填写。',
              )
            )
              update({ type: e.target.value as SparkPropertyType })
          }}
        >
          {sparkTypes.map((t) => (
            <option key={t} value={t}>
              {typeNames[t]}
            </option>
          ))}
        </select>
      </label>
      {(d.type === 'list' || d.type === 'color') && (
        <label>
          {d.type === 'color'
            ? '可选颜色（每行一个 #RRGGBB，留空可自由选色）'
            : '列表候选项（每行一个）'}
          <textarea
            aria-label={`候选项 ${d.name}`}
            rows={4}
            value={options}
            onChange={(e) => setOptions(e.target.value)}
          />
          <Button
            variant="outline"
            onClick={() => {
              const values = options
                .split(/\r?\n/)
                .map((x) => x.trim())
                .filter(Boolean)
              if (d.type === 'color' && values.some((x) => !/^#[\da-f]{6}$/i.test(x))) {
                onError('颜色须为 #RRGGBB')
                return
              }
              update({ options: values })
            }}
          >
            保存候选项
          </Button>
        </label>
      )}
      <label>
        <input
          type="checkbox"
          aria-label={`新便签默认包含 ${d.name}`}
          checked={session.getSnapshot().document.defaultDefinitionIds.includes(d.id)}
          onChange={(e) => {
            try {
              session.setDefault(d.id, e.target.checked)
            } catch (error) {
              onError(String(error))
            }
          }}
        />
        新便签默认包含
      </label>
      <Button
        variant="outline"
        onClick={() => {
          if (
            window.confirm(
              `删除定义“${d.name}”？将停止新增使用并移出默认结构，旧便签的属性和值保留。`,
            )
          )
            session.archiveDefinition(d.id)
        }}
      >
        删除定义…
      </Button>
    </div>
  )
}
export function SparkSettings({ spark, onError }: SettingsContentProps) {
  return spark ? (
    <SparkDefinitions session={spark} onError={onError} />
  ) : (
    <p>请先选择日记文件夹。</p>
  )
}
function SparkDefinitions({
  session,
  onError,
}: {
  session: SparkSession
  onError: (s: string) => void
}) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot),
    [name, setName] = useState(''),
    [type, setType] = useState<SparkPropertyType>('text')
  useEffect(() => {
    void session.ensureLoaded()
  }, [session])
  return (
    <>
      <p>本页管理可复用定义；详情中仅选择属性和填写值。背景色槽位在个性化中，与颜色属性无关。</p>
      <p>
        默认开关只影响新便签。本条便签增删属性也会更新下一条的默认结构。删除定义会停用并保留旧值；旧数据迁移后首次编辑才写入新版文件。
      </p>
      {snapshot.error && <p role="alert">{snapshot.error}；可回灵感页处理重新读取或覆盖保存。</p>}
      <fieldset disabled={!snapshot.loaded || snapshot.blocked || snapshot.loading}>
        <form
          className="settings-card"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              const id = session.define({ name, type, options: [] })
              session.setDefault(id, true)
              setName('')
            } catch (error) {
              onError(String(error))
            }
          }}
        >
          <label>
            新属性名称
            <input
              aria-label="新属性定义名称"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            类型
            <select
              aria-label="新属性定义类型"
              value={type}
              onChange={(e) => setType(e.target.value as SparkPropertyType)}
            >
              {sparkTypes.map((t) => (
                <option key={t} value={t}>
                  {typeNames[t]}
                </option>
              ))}
            </select>
          </label>
          <Button disabled={!name.trim()}>新增属性定义</Button>
        </form>
        {snapshot.document.definitions
          .filter((d) => !d.archived)
          .map((d) => (
            <DefinitionEditor
              key={`${d.id}:${d.name}:${d.type}:${JSON.stringify(d.options)}`}
              definition={d}
              session={session}
              onError={onError}
            />
          ))}
        {!!snapshot.document.definitions.filter((d) => d.archived).length && (
          <p>
            已停用定义：
            {snapshot.document.definitions
              .filter((d) => d.archived)
              .map((d) => d.name)
              .join('、')}
            。旧便签仍保留其值，可在详情单独移除。
          </p>
        )}
      </fieldset>
      <Button variant="outline" onClick={() => void session.flush()}>
        保存灵感属性设置
      </Button>
    </>
  )
}
