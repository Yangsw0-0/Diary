import { useEffect, useState, useSyncExternalStore } from 'react'
import { Plus, Ellipsis, SlidersHorizontal } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { SparkSession } from '@/application/SparkSession'
import type { SparkDefinition } from '@/domain/Spark'
import { Button } from '@/components/ui/button'
import { Badge, Switch } from '@/components/ui/form-controls'
import { Alert } from '@/components/ui/alert'
import { Dialog } from '@/components/ui/dialog'
import { SaveIndicator } from '@/shared/SaveIndicator'
import { SparkDefinitionDialog, typeNames } from './SparkDefinitionDialog'
import type { SettingsContentProps } from './settingsTypes'
export { typeNames } from './SparkDefinitionDialog'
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
    [editing, setEditing] = useState<{ definition: SparkDefinition | null } | null>(null),
    [stopping, setStopping] = useState<SparkDefinition | null>(null)
  useEffect(() => {
    void session.ensureLoaded()
  }, [session])
  const ready = snapshot.loaded && !snapshot.loading && !snapshot.blocked
  const active = snapshot.document.definitions.filter((d) => !d.archived)
  const run = (fn: () => void) => {
    try {
      fn()
    } catch (e) {
      onError(e instanceof Error ? e.message : '无法修改属性')
    }
  }
  return (
    <div className="property-settings">
      <div className="property-list-toolbar">
        <p>管理填写方式，以及新便签默认包含哪些属性。</p>
        <div className="ui-toolbar-actions">
          <SaveIndicator
            state={
              snapshot.error
                ? 'error'
                : snapshot.saving
                  ? 'saving'
                  : snapshot.dirty
                    ? 'dirty'
                    : 'saved'
            }
            label="保存灵感属性设置"
            title={snapshot.error ?? (snapshot.dirty ? '更改待保存，点击重试' : '更改已保存')}
            onSave={() => void session.flush()}
          />
          <Button disabled={!ready} onClick={() => setEditing({ definition: null })}>
            <Plus aria-hidden="true" />
            新增属性
          </Button>
        </div>
      </div>
      <p className="ui-description">
        更改自动保存。在某条便签中增删属性，也会记住下一条的属性组合；已有便签不受默认开关影响。
      </p>
      {snapshot.error && (
        <Alert variant="error">{snapshot.error}。请重试保存，或回到灵感页面处理读取与冲突。</Alert>
      )}
      {snapshot.loading && <p role="status">正在读取属性…</p>}
      <div className="property-table" role="table" aria-label="灵感属性列表">
        <div className="property-table-head" role="row">
          <span role="columnheader">属性</span>
          <span role="columnheader">类型</span>
          <span role="columnheader">新便签默认</span>
          <span role="columnheader" className="sr-only">
            操作
          </span>
        </div>
        {active.map((d) => (
          <div role="row" key={d.id} className="property-table-row">
            <span role="cell">
              <button
                className="property-name"
                title={d.name}
                disabled={!ready}
                onClick={() => setEditing({ definition: d })}
              >
                <SlidersHorizontal aria-hidden="true" />
                <span>{d.name}</span>
              </button>
            </span>
            <span role="cell">
              <Badge>{typeNames[d.type]}</Badge>
            </span>
            <span role="cell">
              <Switch
                disabled={!ready}
                aria-label={`新便签默认包含 ${d.name}`}
                checked={snapshot.document.defaultDefinitionIds.includes(d.id)}
                onCheckedChange={(value) => run(() => session.setDefault(d.id, value))}
              />
            </span>
            <span role="cell">
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`属性操作 ${d.name}`}
                    disabled={!ready}
                  >
                    <Ellipsis aria-hidden="true" />
                  </Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content className="ui-context-menu" align="end">
                    <DropdownMenu.Group>
                      <DropdownMenu.Item
                        className="ui-menu-item"
                        onSelect={() => setEditing({ definition: d })}
                      >
                        编辑属性
                      </DropdownMenu.Item>
                      <DropdownMenu.Item className="ui-menu-item" onSelect={() => setStopping(d)}>
                        停用属性…
                      </DropdownMenu.Item>
                    </DropdownMenu.Group>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </span>
          </div>
        ))}
      </div>
      {!active.length && ready && (
        <p className="property-empty">还没有可用属性。添加一个，在便签中整理想法。</p>
      )}
      {snapshot.document.definitions.some((d) => d.archived) && (
        <details className="property-archived">
          <summary>已停用属性</summary>
          <p className="ui-description">这些属性不再用于新便签，原来的内容仍保留。</p>
          {snapshot.document.definitions
            .filter((d) => d.archived)
            .map((d) => (
              <Badge key={d.id}>{d.name}</Badge>
            ))}
        </details>
      )}
      {editing && (
        <SparkDefinitionDialog
          definition={editing.definition}
          session={session}
          onClose={() => setEditing(null)}
        />
      )}
      {stopping && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setStopping(null)
          }}
          title="停用这个属性？"
          description={`“${stopping.name}”会从新便签的默认组合中移除。已有便签的属性和值保留，不会被删除。`}
          footer={
            <>
              <Button variant="outline" onClick={() => setStopping(null)}>
                取消
              </Button>
              <Button
                variant="destructive"
                onClick={() =>
                  run(() => {
                    session.archiveDefinition(stopping.id)
                    setStopping(null)
                  })
                }
              >
                停用属性
              </Button>
            </>
          }
        >
          <p className="ui-description">如只想修改当前便签，请在便签详情移除该项。</p>
        </Dialog>
      )}
    </div>
  )
}
