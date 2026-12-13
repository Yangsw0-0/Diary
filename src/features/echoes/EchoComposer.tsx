import { clipboardMarkdown } from './clipboardMarkdown'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import type { AIService, EchoRole } from '@/application/EchoPreferences'
import type { RequestSnapshot, ShareScope } from '@/application/EchoRequest'
import { messageKinds, type MessageKind } from '@/domain/Echo'
import { HistoryOptions } from './AISettings'

interface Props {
  mode: 'local' | 'ai'
  onMode: (mode: 'local' | 'ai') => void
  role?: EchoRole | undefined
  roles: EchoRole[]
  service?: AIService | undefined
  onRole: (id: string) => void
  text: string
  onText: (text: string) => void
  excerpt: boolean
  running: boolean
  onStop: () => void
  onLocal: (kind: MessageKind, source: string) => void
  onPreview: (scope: ShareScope, history: string) => RequestSnapshot | null
  preview: RequestSnapshot | null
  onClosePreview: () => void
  onSend: () => void
  onSettings: () => void
  disabled: boolean
}
export function EchoComposer(p: Props) {
  const [kind, setKind] = useState<MessageKind>('answer')
  const [source, setSource] = useState('')
  const [scope, setScope] = useState<ShareScope>(p.excerpt ? 'excerpt' : 'none')
  const [history, setHistory] = useState(p.role?.history ?? '3')
  const model = p.role?.model || p.service?.model
  return (
    <div className="echo-composer journal-form">
      <div className="journal-tools">
        <Button
          variant={p.mode === 'local' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => p.onMode('local')}
        >
          粘贴 / 手记
        </Button>
        <Button
          variant={p.mode === 'ai' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => p.onMode('ai')}
        >
          向 AI 提问
        </Button>
        {p.running && (
          <Button variant="outline" size="sm" onClick={p.onStop}>
            停止生成
          </Button>
        )}
      </div>
      {p.mode === 'local' ? (
        <div className="journal-tools">
          <select
            aria-label="消息类型"
            value={kind}
            onChange={(e) => setKind(e.target.value as MessageKind)}
          >
            {Object.entries(messageKinds).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <input
            aria-label="消息来源"
            placeholder="来源（可选）"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
        </div>
      ) : (
        <>
          <div className="journal-tools">
            <select
              aria-label="回复角色"
              value={p.role?.id ?? ''}
              onChange={(e) => {
                p.onRole(e.target.value)
                setHistory(p.roles.find((role) => role.id === e.target.value)?.history ?? '3')
              }}
            >
              <option value="">选择角色</option>
              {p.roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <span className="journal-muted">
              {p.service && model ? `${p.service.name} · ${model}` : '需要配置角色、服务和模型'}
            </span>
            <Button size="sm" variant="ghost" onClick={p.onSettings}>
              角色设置
            </Button>
          </div>
          <div className="journal-tools">
            <select
              aria-label="发送范围"
              value={scope}
              onChange={(e) => setScope(e.target.value as ShareScope)}
            >
              <option value="none">不附正文</option>
              <option value="excerpt" disabled={!p.excerpt}>
                仅引用选段
              </option>
              <option value="whole">附整篇日记</option>
            </select>
            <select
              aria-label="历史范围"
              value={history}
              onChange={(e) => setHistory(e.target.value)}
            >
              <HistoryOptions />
            </select>
          </div>
        </>
      )}
      <textarea
        rows={3}
        className="echo-content"
        aria-label={p.mode === 'ai' ? '问题' : '粘贴或写下内容'}
        value={p.text}
        onChange={(e) => p.onText(e.target.value)}
        onPaste={(event) => {
          if (p.mode !== 'local') return
          const data = event.clipboardData
          const content = clipboardMarkdown(
            data.getData('text/plain'),
            data.getData('text/html'),
            data.getData('text/markdown'),
          )
          if (content === null) return
          event.preventDefault()
          const input = event.currentTarget
          const start = input.selectionStart
          p.onText(p.text.slice(0, start) + content + p.text.slice(input.selectionEnd))
          requestAnimationFrame(() =>
            input.setSelectionRange(start + content.length, start + content.length),
          )
        }}
      />
      <div className="journal-tools echo-composer-actions">
        {p.mode === 'local' ? (
          <Button
            size="sm"
            disabled={p.disabled || !p.text.trim()}
            onClick={() => p.onLocal(kind, source)}
          >
            保存到回响
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={p.disabled || p.running || !model || !p.text.trim()}
            onClick={() => p.onPreview(scope, history)}
          >
            预览请求
          </Button>
        )}
      </div>
      {p.preview && (
        <Dialog
          open
          onOpenChange={(open) => !open && p.onClosePreview()}
          title="确认发送到 AI 服务"
          description={`接收方 ${new URL(p.preview.base).host} · ${p.preview.model}。下方列出实际发送的全部文本，历史中可能含有旧引用。`}
          footer={
            <>
              <Button variant="outline" onClick={p.onClosePreview}>
                返回编辑
              </Button>
              <Button onClick={p.onSend}>确认发送</Button>
            </>
          }
        >
          <ol className="echo-preview">
            {p.preview.messages.map((m, index) => (
              <li key={index}>
                <strong>
                  {{ system: '系统提示词', user: '用户内容', assistant: '历史回答' }[m.role]}
                </strong>
                <pre>{m.content}</pre>
              </li>
            ))}
          </ol>
        </Dialog>
      )}
    </div>
  )
}
