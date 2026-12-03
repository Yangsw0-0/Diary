import { Input, NativeSelect, Field } from '@/components/ui/form-controls'
import { useSyncExternalStore } from 'react'
import type { FontLibrary } from '@/application/FontLibrary'
import { builtinFonts } from '@/application/FontPreferences'
import { Button } from '@/components/ui/button'
import type { SettingsContentProps } from './settingsTypes'
export function FontSettings({ fonts, onError }: SettingsContentProps) {
  return fonts ? <FontControls library={fonts} onError={onError} /> : <p>字体设置不可用。</p>
}
function FontControls({
  library,
  onError,
}: {
  library: FontLibrary
  onError: (s: string) => void
}) {
  const snapshot = useSyncExternalStore(library.subscribe, library.getSnapshot)
  return (
    <>
      <div className="settings-card font-setting">
        <h3>界面与内容独立字体</h3>
        {(['ui', 'content'] as const).map((target) => (
          <Field
            key={target}
            label={target === 'ui' ? 'App UI 字体' : '内容字体'}
            htmlFor={`font-${target}`}
          >
            <div className="font-select-controls">
              <NativeSelect
                id={`font-${target}`}
                aria-label={target === 'ui' ? 'App UI 字体' : '内容字体'}
                value={snapshot.choices[target]}
                onChange={(e) => {
                  try {
                    library.select(target, e.target.value)
                  } catch (error) {
                    onError(String(error))
                  }
                }}
              >
                {Object.entries(builtinFonts).map(([id, value]) => (
                  <option key={id} value={id}>
                    {value.name}
                  </option>
                ))}
                {snapshot.entries.map((f) => (
                  <option key={f.id} value={f.id} disabled={!f.loaded}>
                    {f.name}
                    {f.loaded ? '' : '（无法加载）'}
                  </option>
                ))}
                {!Object.hasOwn(builtinFonts, snapshot.choices[target]) &&
                  !snapshot.entries.some((f) => f.id === snapshot.choices[target]) && (
                    <option value={snapshot.choices[target]}>
                      所选字体不在当前目录，使用默认回退
                    </option>
                  )}
              </NativeSelect>
              <Button variant="outline" onClick={() => library.select(target, 'default')}>
                恢复{target === 'ui' ? 'UI' : '内容'}默认字体
              </Button>
            </div>
            <p className="font-preview" style={{ fontFamily: library.css(target) }}>
              静静记下今天的想法 · Diary 0123
            </p>
          </Field>
        ))}
      </div>
      <div className="settings-card font-setting">
        <h3>导入本地字体</h3>
        <p>
          TTF、OTF、WOFF、WOFF2；可多选。ZIP请先手动解压，再选择字体文件。单个20MiB、总100MiB、最多30个。字体文件保存在当前日记目录
          .diary-fonts，离线可用；换目录找不到字体时回退默认。
        </p>
        <p>
          请核对字体许可证和中文字形覆盖。名称显示文件名（过长名称会缩短）；导入不代表覆盖全部中文或所有粗细。
        </p>
        <Input
          type="file"
          multiple
          accept=".ttf,.otf,.woff,.woff2"
          aria-label="导入字体文件"
          disabled={snapshot.loading}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            void library.importFiles(files).catch((error) => onError(String(error)))
          }}
        />
        {snapshot.loading && <p role="status">正在加载字体…</p>}
        {snapshot.error && <p role="alert">{snapshot.error}</p>}
        {snapshot.entries.map((f) => (
          <div key={f.id} className="font-entry">
            <strong>{f.name}</strong>
            <span>{(f.size / 1024 / 1024).toFixed(2)} MiB</span>
            <p className="font-preview" style={{ fontFamily: library.css('content', f.id) }}>
              春日来信 / A quiet idea 123
            </p>
            {f.error && <p>{f.error}</p>}
            <div className="settings-colors">
              <Button
                disabled={!f.loaded}
                variant="outline"
                onClick={() => library.select('ui', f.id)}
              >
                应用到UI
              </Button>
              <Button
                disabled={!f.loaded}
                variant="outline"
                onClick={() => library.select('content', f.id)}
              >
                应用到内容
              </Button>
              <Button
                variant="outline"
                disabled={snapshot.loading}
                onClick={() => {
                  if (window.confirm(`移除字体“${f.name}”？使用它的界面会回退默认字体。`))
                    void library.remove(f.id).catch((e) => onError(String(e)))
                }}
              >
                移除字体…
              </Button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
