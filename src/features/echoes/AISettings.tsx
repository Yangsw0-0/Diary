import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { SettingsRow } from '@/shared/UiPatterns'
import {
  newRole,
  newService,
  updateEchoPreferences,
  updateEntry,
  useEchoPreferences,
  type AIService,
  type EchoRole,
} from '@/application/EchoPreferences'
import { changeCredential, credentialState, listModels } from '@/infrastructure/EchoNetwork'
import { compressImage } from '@/infrastructure/FootprintImages'
import { appMessage } from '@/infrastructure/SidecarGateway'

export function TmdbCredit() {
  return (
    <div className="tmdb-credit journal-tools">
      <img width="40" height="29" alt="TMDB" src="/credits/tmdb.png" />
      <small>This product uses the TMDB API but is not endorsed or certified by TMDB.</small>
    </div>
  )
}

const tmdb = { id: 'tmdb', base: 'https://api.themoviedb.org/3' }
export function AISettings() {
  const { services } = useEchoPreferences()
  const [draft, setDraft] = useState<AIService | null>(null)
  const [preset, setPreset] = useState<'openai' | 'deepseek' | 'custom'>('openai')
  const [message, setMessage] = useState('')
  const old = services.find((svc) => svc.id === draft?.id)
  function save() {
    if (!draft) return
    try {
      const base = new URL(draft.base.trim())
      if (
        base.protocol !== 'https:' ||
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        !draft.name.trim()
      )
        throw new Error('请填写服务名称和 HTTPS API 基础地址')
      if (
        old &&
        old.base !== draft.base.trim() &&
        !window.confirm('端点已改变。请为新端点重新配置凭据，角色之后将使用新端点。继续？')
      )
        return
      updateEchoPreferences((p) => ({
        ...p,
        services: updateEntry(p.services, {
          ...draft,
          name: draft.name.trim(),
          base: base.toString().replace(/\/$/, ''),
        }),
      }))
      setDraft(null)
      setMessage('')
    } catch (reason) {
      setMessage(appMessage(reason))
    }
  }
  return (
    <>
      <div className="journal-tools">
        <select
          aria-label="服务类型"
          value={preset}
          onChange={(e) => setPreset(e.target.value as typeof preset)}
        >
          <option value="openai">OpenAI</option>
          <option value="deepseek">DeepSeek</option>
          <option value="custom">自定义兼容服务</option>
        </select>
        <Button
          size="sm"
          onClick={() => {
            setMessage('')
            setDraft(newService(preset))
          }}
        >
          新增服务
        </Button>
      </div>
      {services.map((service) => (
        <SettingsRow key={service.id} title={service.name} description={service.base}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMessage('')
              setDraft(service)
            }}
          >
            编辑
          </Button>
        </SettingsRow>
      ))}
      <SettingsRow
        title="TMDB 电影补全"
        description="使用 TMDB API 读取访问令牌。令牌保存在系统钥匙串。"
      >
        <CredentialControls {...tmdb} />
      </SettingsRow>
      <TmdbCredit />
      {draft && (
        <Dialog
          open
          onOpenChange={(open) => !open && setDraft(null)}
          title="AI 服务"
          description="端点、模型和凭据分别管理。"
          footer={<Button onClick={save}>保存服务</Button>}
        >
          <div className="journal-form">
            <label>
              名称
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              HTTPS API 基础地址
              <input
                value={draft.base}
                onChange={(e) => setDraft({ ...draft, base: e.target.value })}
              />
            </label>
            <label>
              协议
              <select
                value={draft.protocol}
                onChange={(e) =>
                  setDraft({ ...draft, protocol: e.target.value as AIService['protocol'] })
                }
              >
                <option value="responses">Responses API</option>
                <option value="chat">Chat Completions</option>
              </select>
            </label>
            <label>
              默认模型
              <input
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              />
            </label>
            <label className="journal-check">
              <input
                type="checkbox"
                checked={draft.stream}
                onChange={(e) => setDraft({ ...draft, stream: e.target.checked })}
              />
              流式生成
            </label>
            {old && old.base === draft.base && (
              <CredentialControls
                id={old.id}
                base={old.base}
                onModel={(model) => setDraft({ ...draft, model })}
              />
            )}
            {message && <p role="alert">{message}</p>}
          </div>
        </Dialog>
      )}
    </>
  )
}

function CredentialControls({
  id,
  base,
  onModel,
}: {
  id: string
  base: string
  onModel?: (model: string) => void
}) {
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [secret, setSecret] = useState('')
  const [message, setMessage] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    void credentialState(id, base).then(
      (state) => {
        if (active) setConfigured(state)
      },
      (reason) => {
        if (active) setMessage(appMessage(reason))
      },
    )
    return () => {
      active = false
    }
  }, [id, base])
  const action = async (run: () => Promise<void>) => {
    setMessage('')
    setBusy(true)
    try {
      await run()
    } catch (reason) {
      setMessage(appMessage(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="journal-form">
      <div className="journal-tools">
        <span>
          {configured === null ? '钥匙串状态未知' : configured ? '密钥已配置' : '未配置密钥'}
        </span>
        <Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>
          {configured ? '替换密钥' : '配置密钥'}
        </Button>
        {configured && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm('清除此端点保存的密钥？'))
                void action(async () => {
                  await changeCredential(id, base, null)
                  setConfigured(false)
                  setModels([])
                })
            }}
          >
            清除
          </Button>
        )}
      </div>
      {editing && (
        <div className="journal-tools">
          <input
            type="password"
            aria-label="新 API 密钥"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!secret.trim() || busy}
            onClick={() => {
              const value = secret.trim()
              setSecret('')
              void action(async () => {
                await changeCredential(id, base, value)
                setConfigured(true)
                setEditing(false)
              })
            }}
          >
            存入钥匙串
          </Button>
        </div>
      )}
      {onModel && configured && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void action(async () => {
              const next = await listModels(id, base)
              setModels(next)
              setMessage(
                next.length ? '连接测试成功，已读取模型列表' : '连接测试成功，服务返回空模型列表',
              )
            })
          }
        >
          测试连接并拉取模型
        </Button>
      )}
      {models.length > 0 && (
        <select
          aria-label="使用服务返回的模型"
          defaultValue=""
          onChange={(e) => onModel?.(e.target.value)}
        >
          <option value="" disabled>
            选择模型
          </option>
          {models.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      )}
      {message && <span role="status">{message}</span>}
    </div>
  )
}

export function RoleSettings() {
  const prefs = useEchoPreferences()
  const [draft, setDraft] = useState<EchoRole | null>(null)
  const [message, setMessage] = useState('')
  const apply = (role: EchoRole) => {
    try {
      updateEchoPreferences((p) => ({ ...p, roles: updateEntry(p.roles, role) }))
      setDraft(null)
    } catch (reason) {
      setMessage(appMessage(reason))
    }
  }
  return (
    <>
      <div className="journal-tools">
        <Button
          size="sm"
          onClick={() => {
            setMessage('')
            setDraft(newRole())
          }}
        >
          新增角色
        </Button>
        <label className="journal-check">
          默认角色
          <select
            value={prefs.defaultRole}
            onChange={(e) => {
              const defaultRole = e.target.value
              updateEchoPreferences((p) => ({ ...p, defaultRole }))
            }}
          >
            <option value="">手动选择</option>
            {prefs.roles
              .filter((r) => !r.archived)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      {prefs.roles.map((role) => (
        <SettingsRow
          key={role.id}
          title={role.name}
          description={
            role.archived
              ? '已归档'
              : (prefs.services.find((s) => s.id === role.service)?.name ?? '未配置服务')
          }
        >
          <div className="journal-tools">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setMessage('')
                setDraft(role)
              }}
            >
              编辑
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setMessage('')
                setDraft({
                  ...role,
                  id: crypto.randomUUID(),
                  name: role.name + ' 副本',
                  archived: false,
                })
              }}
            >
              复制
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => apply({ ...role, archived: !role.archived })}
            >
              {role.archived ? '恢复' : '归档'}
            </Button>
          </div>
        </SettingsRow>
      ))}
      {draft && (
        <Dialog
          open
          onOpenChange={(open) => !open && setDraft(null)}
          title="回响角色"
          description="历史消息保留当时的角色和模型。"
          footer={
            <Button
              disabled={!draft.name.trim()}
              onClick={() => apply({ ...draft, name: draft.name.trim() })}
            >
              保存角色
            </Button>
          }
        >
          <div className="journal-form">
            <label>
              名称
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            {draft.avatar && <img className="echo-avatar" src={draft.avatar} alt="角色头像" />}
            <label>
              本地头像
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const id = draft.id
                  void compressImage(file, 80)
                    .then((blob) => {
                      const reader = new FileReader()
                      reader.onload = () =>
                        setDraft((current) =>
                          current?.id === id
                            ? { ...current, avatar: String(reader.result) }
                            : current,
                        )
                      reader.readAsDataURL(blob)
                    })
                    .catch((reason) => setMessage(appMessage(reason)))
                }}
              />
            </label>
            <label>
              系统提示词
              <textarea
                rows={5}
                value={draft.instructions}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
              />
            </label>
            <label>
              服务
              <select
                value={draft.service}
                onChange={(e) => setDraft({ ...draft, service: e.target.value })}
              >
                <option value="">未配置</option>
                {prefs.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              模型
              <input
                value={draft.model}
                placeholder="使用服务默认模型"
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              />
            </label>
            <label>
              默认历史范围
              <select
                value={draft.history}
                onChange={(e) => setDraft({ ...draft, history: e.target.value })}
              >
                <HistoryOptions />
              </select>
            </label>
            {message && <p role="alert">{message}</p>}
          </div>
        </Dialog>
      )}
    </>
  )
}

export function HistoryOptions() {
  return (
    <>
      <option value="0">无历史</option>
      <option value="1">最近 1 轮</option>
      <option value="3">最近 3 轮</option>
      <option value="10">最近 10 轮</option>
      <option value="all">当前对话全部</option>
    </>
  )
}
