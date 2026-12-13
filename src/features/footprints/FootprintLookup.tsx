import { TmdbCredit } from '@/features/echoes/AISettings'
import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { providers, type Citation, type Provider } from '@/domain/Footprints'
import { cancelNetwork } from '@/infrastructure/EchoNetwork'
import { appMessage } from '@/infrastructure/SidecarGateway'
import { imageBlob, saveImage } from '@/infrastructure/FootprintImages'
import { openExternalLink } from '@/infrastructure/openExternalLink'

interface Candidate extends Omit<Citation, 'provider'> {
  title: string
  cover: string
}
const credits: Record<Provider, string> = {
  movie: '电影资料与候选封面来自 TMDB。',
  anime: '元数据来自 AniList。候选封面仅用于本次选择。',
  book: '书目信息与封面来自 Open Library。',
  game: 'Apple 软件搜索覆盖中国区 App Store 游戏。',
  place: '城市与地名索引来自 GeoNames，由 Open-Meteo 提供。',
}
export function FootprintLookup({
  provider,
  name,
  existing,
  root,
  hasCover,
  close,
  apply,
}: {
  provider: Provider
  name: string
  existing: Citation | null
  root: string
  hasCover: boolean
  close: () => void
  apply: (selection: { citation: Citation; name?: string; cover?: string }) => void
}) {
  const [query, setQuery] = useState(name)
  const [results, setResults] = useState<Candidate[] | null>(null)
  const [current, setCurrent] = useState<Candidate | null>(null)
  const [useTitle, setUseTitle] = useState(false)
  const [useCover, setUseCover] = useState(false)
  const [fields, setFields] = useState({ year: true, detail: true, rating: true, source: true })
  const [copying, setCopying] = useState(false)

  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef('')
  useEffect(
    () => () => {
      if (running.current) void cancelNetwork(running.current).catch(() => {})
    },
    [],
  )
  async function search() {
    if (running.current || !query.trim()) return
    const id = crypto.randomUUID()
    running.current = id
    setBusy(true)
    setError('')
    setResults(null)
    setCurrent(null)
    try {
      const rows = await invoke<Candidate[]>('search_footprints', {
        provider,
        query: query.trim(),
        requestId: id,
      })
      if (running.current === id) setResults(rows)
    } catch (reason) {
      if (running.current === id) setError(appMessage(reason))
    } finally {
      if (running.current === id) {
        running.current = ''
        setBusy(false)
      }
    }
  }
  async function applyFields() {
    if (!current || copying) return
    if (
      !fields.source &&
      existing &&
      existing.url !== current.url &&
      (fields.year || fields.detail || fields.rating)
    ) {
      setError('保存其他来源的字段时，请同时选择来源，或保留原字段。')
      return
    }
    setCopying(true)
    setError('')
    try {
      const reference =
        useCover && current.cover
          ? await saveImage(
              root,
              imageBlob(await invoke<ArrayBuffer>('preview_search_cover', { url: current.cover })),
            )
          : ''
      const citation: Citation = {
        provider: fields.source ? providers[provider] : (existing?.provider ?? providers[provider]),
        url: fields.source ? current.url : (existing?.url ?? current.url),
        year: fields.year ? current.year : (existing?.year ?? ''),
        detail: fields.detail ? current.detail : (existing?.detail ?? ''),
        rating: fields.rating ? current.rating : (existing?.rating ?? ''),
      }
      const city = fields.source ? current.city : existing?.city
      if (city) citation.city = city
      apply({
        citation,
        ...(useTitle ? { name: current.title } : {}),
        ...(reference ? { cover: reference } : {}),
      })
    } catch (reason) {
      setError(appMessage(reason))
    } finally {
      setCopying(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !copying && close()}
      title="联网补全"
      description={`${providers[provider]} · ${credits[provider]}`}
      footer={
        current ? (
          <>
            <Button variant="outline" onClick={() => setCurrent(null)}>
              返回候选
            </Button>
            <Button disabled={copying} onClick={() => void applyFields()}>
              {copying ? '正在保存…' : '采用选中字段'}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="journal-form">
        {provider === 'movie' && <TmdbCredit />}
        {current ? (
          <dl className="foot-preview">
            <dt>名称</dt>
            <dd>
              {current.title}
              <label className="journal-check">
                <input
                  type="checkbox"
                  checked={useTitle}
                  onChange={(e) => setUseTitle(e.target.checked)}
                />
                替换现有名称
              </label>
            </dd>
            {(['year', 'detail', 'rating'] as const).map((key) => (
              <div key={key} className="foot-preview-field">
                <dt>{{ year: '第三方年份', detail: '版本信息', rating: '第三方评分' }[key]}</dt>
                <dd>
                  <label className="journal-check">
                    <input
                      type="checkbox"
                      checked={fields[key]}
                      onChange={(e) => setFields({ ...fields, [key]: e.target.checked })}
                    />
                    {current[key] || '未提供'}
                  </label>
                  {existing?.[key] && <small>当前：{existing[key]}</small>}
                </dd>
              </div>
            ))}
            <dt>来源</dt>
            <dd>
              <label className="journal-check">
                <input
                  type="checkbox"
                  checked={fields.source}
                  disabled={!existing}
                  onChange={(e) => setFields({ ...fields, source: e.target.checked })}
                />
                采用来源
              </label>
              <button
                type="button"
                className="journal-link"
                onClick={() =>
                  void openExternalLink(current.url).catch((reason) => setError(appMessage(reason)))
                }
              >
                {providers[provider]}
              </button>
            </dd>
            {provider === 'movie' && current.cover && (
              <>
                <dt>封面</dt>
                <dd>
                  <label className="journal-check">
                    <input
                      type="checkbox"
                      checked={useCover}
                      onChange={(e) => setUseCover(e.target.checked)}
                    />
                    {hasCover ? '我有权保存这张图并替换封面' : '我有权保存这张图，保留离线副本'}
                  </label>
                </dd>
              </>
            )}
          </dl>
        ) : (
          <>
            <label>
              即将发送的检索词
              <input
                value={query}
                maxLength={200}
                disabled={busy}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="journal-tools">
              <Button size="sm" disabled={busy || !query.trim()} onClick={() => void search()}>
                确认检索
              </Button>
              {busy && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const id = running.current
                    running.current = ''
                    setBusy(false)
                    void cancelNetwork(id).catch(() => {})
                  }}
                >
                  取消检索
                </Button>
              )}
            </div>
            {results?.length === 0 && <p role="status">没有找到候选，可换检索词或手动记录。</p>}
            {results?.map((row, index) => (
              <div key={row.url + index} className="foot-candidate">
                {row.cover && <SearchCover url={row.cover} />}
                <div>
                  <strong>{row.title}</strong>
                  <p>
                    {[
                      row.year,
                      row.detail,
                      providers[provider],
                      row.rating && `第三方评分 ${row.rating}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setUseTitle(false)
                    setUseCover(false)
                    setFields({
                      year: !existing?.year,
                      detail: !existing?.detail,
                      rating: !existing?.rating,
                      source: !existing,
                    })
                    setCurrent(row)
                  }}
                >
                  预览字段
                </Button>
              </div>
            ))}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
function SearchCover({ url }: { url: string }) {
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  return src ? (
    <img src={src} alt="候选封面" onLoad={(e) => URL.revokeObjectURL(e.currentTarget.src)} />
  ) : (
    <Button
      size="sm"
      variant="ghost"
      disabled={failed}
      onClick={() =>
        void invoke<ArrayBuffer>('preview_search_cover', { url }).then(
          (data) => setSrc(URL.createObjectURL(imageBlob(data))),
          () => setFailed(true),
        )
      }
    >
      {failed ? '图片不可用' : '查看封面'}
    </Button>
  )
}
