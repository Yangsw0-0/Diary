import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { messageKinds, type EchoMessage } from '@/domain/Echo'
import { EchoMarkdown } from './EchoMarkdown'

export function EchoMessages({
  messages,
  onChange,
  onRetry,
  requestRunning,
}: {
  messages: EchoMessage[]
  requestRunning: boolean
  onChange: (update: (messages: EchoMessage[]) => EchoMessage[]) => void
  onRetry: (message: EchoMessage) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    const el = viewport.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [messages])
  return (
    <div
      className="echo-messages"
      ref={viewport}
      onScroll={() => {
        const el = viewport.current
        if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      }}
    >
      {!messages.length && <p className="journal-muted">粘贴已有回应、写下手记，或向角色提问。</p>}
      {messages.map((message) => (
        <Message
          key={message.id}
          message={
            message.state === 'running' && !requestRunning
              ? { ...message, state: 'error' }
              : message
          }
          onChange={onChange}
          onRetry={onRetry}
        />
      ))}
    </div>
  )
}

function Message({
  message,
  onChange,
  onRetry,
}: {
  message: EchoMessage
  onChange: (fn: (values: EchoMessage[]) => EchoMessage[]) => void
  onRetry: (message: EchoMessage) => void
}) {
  const [source, setSource] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [alert, setAlert] = useState('')
  const status = {
    running: '生成中',
    stopped: '已停止 · 保留部分内容',
    error: '生成中断 · 保留部分内容',
    complete: '',
  }[message.state ?? 'complete']
  function edit() {
    if (editing === null || !editing.trim()) return
    onChange((values) => values.map((m) => (m.id === message.id ? { ...m, body: editing } : m)))
    setEditing(null)
  }
  return (
    <article className={`echo-message ${message.kind}`}>
      <header>
        {message.avatar?.startsWith('data:image/png;base64,') && (
          <img className="echo-avatar" src={message.avatar} alt="" />
        )}
        <strong>{message.source || messageKinds[message.kind]}</strong>
        {message.model && <span>{message.model}</span>}
        {message.recipient && <span>{message.recipient}</span>}
        <time dateTime={message.createdAt}>
          {new Date(message.createdAt).toLocaleString('zh-CN', {
            dateStyle: 'short',
            timeStyle: 'short',
          })}
        </time>
        {status && <span role="status">{status}</span>}
        {message.selected === false && <span>旧答案</span>}
      </header>
      {editing !== null ? (
        <div className="journal-form">
          <textarea
            className="echo-content"
            aria-label="编辑消息"
            rows={6}
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
          />
          <div className="journal-tools">
            <Button size="sm" onClick={edit}>
              保存修改
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
          </div>
        </div>
      ) : (
        !collapsed &&
        (source ? (
          <pre className="echo-source">{message.body}</pre>
        ) : (
          <EchoMarkdown body={message.body} />
        ))
      )}
      {message.sentContent && !collapsed && (
        <details className="echo-sent-context">
          <summary>当时发送的内容</summary>
          <pre>{message.sentContent}</pre>
        </details>
      )}
      <div className="journal-tools echo-message-actions">
        {message.body.length > 400 && (
          <Button size="sm" variant="ghost" onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? '展开' : '折叠'}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setSource(!source)}>
          {source ? '渲染' : '源码'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void navigator.clipboard.writeText(message.body).then(
              () => setAlert('已复制'),
              () => setAlert('复制失败'),
            )
          }
        >
          复制
        </Button>
        {message.state !== 'running' && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setEditing(message.body)}>
              编辑
            </Button>
            {message.kind === 'answer' && message.variantOf && (
              <Button size="sm" variant="ghost" onClick={() => onRetry(message)}>
                {message.state === 'error' || message.state === 'stopped' ? '重试' : '重新生成'}
              </Button>
            )}
            {message.kind === 'answer' && message.variantOf && message.selected === false && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  onChange((values) =>
                    values.map((m) =>
                      m.variantOf === message.variantOf
                        ? { ...m, selected: m.id === message.id }
                        : m,
                    ),
                  )
                }
              >
                选用此答案
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (window.confirm('删除这条消息？'))
                  onChange((values) => values.filter((m) => m.id !== message.id))
              }}
            >
              删除
            </Button>
          </>
        )}
        {alert && <span role="status">{alert}</span>}
      </div>
    </article>
  )
}
