import { FontPreferences, builtinFonts, fontFallbacks, type FontChoices } from './FontPreferences'
export interface LocalFont {
  readonly id: string
  readonly name: string
  readonly size: number
}
export interface FontGateway {
  list(root?: string): Promise<readonly LocalFont[]>
  read(id: string, root?: string): Promise<ArrayBuffer>
  import(name: string, bytes: Uint8Array, root?: string): Promise<LocalFont>
  remove(id: string, root?: string): Promise<void>
}
interface FontSnapshot {
  readonly entries: readonly (LocalFont & { loaded: boolean; error: string | null })[]
  readonly choices: FontChoices
  readonly loading: boolean
  readonly error: string | null
}
export type FontLoader = (family: string, bytes: ArrayBuffer) => Promise<FontFace>
const loadFace: FontLoader = async (family, bytes) => {
  const face = new FontFace(family, bytes)
  await face.load()
  return face
}
export class FontLibrary {
  private root: string | undefined
  private epoch = 0
  private faces = new Map<string, FontFace>()
  private listeners = new Set<() => void>()
  private snapshot: FontSnapshot
  private importing = false
  private gateway: FontGateway
  private storage: Storage
  private loader: FontLoader
  constructor(gateway: FontGateway, storage: Storage, loader: FontLoader = loadFace) {
    this.gateway = gateway
    this.storage = storage
    this.loader = loader
    this.snapshot = {
      entries: [],
      choices: FontPreferences.load(storage),
      loading: false,
      error: null,
    }
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getSnapshot = () => this.snapshot
  private publish(patch: Partial<FontSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
    this.listeners.forEach((fn) => fn())
  }
  family(id: string) {
    return `DiaryFont_${id.split('-')[0]}`
  }
  css(target: keyof FontChoices, id = this.snapshot.choices[target]): string {
    if (Object.hasOwn(builtinFonts, id))
      return (builtinFonts[id]!.css ? builtinFonts[id]!.css + ', ' : '') + fontFallbacks[target]
    return (this.faces.has(id) ? `"${this.family(id)}", ` : '') + fontFallbacks[target]
  }
  apply() {
    document.documentElement.style.setProperty('--diary-ui-font', this.css('ui'))
    document.documentElement.style.setProperty('--diary-content-font', this.css('content'))
    window.dispatchEvent(new Event('diary-fonts-changed'))
  }
  select(target: keyof FontChoices, id: string) {
    if (!Object.hasOwn(builtinFonts, id) && !this.faces.has(id))
      throw Error('字体不可用，已保留默认回退')
    const choices = { ...this.snapshot.choices, [target]: id }
    FontPreferences.save(this.storage, choices)
    this.publish({ choices })
    this.apply()
  }
  async load(root = this.root): Promise<void> {
    this.root = root
    const epoch = ++this.epoch
    this.clearFaces()
    this.publish({ entries: [], loading: true, error: null })
    this.apply()
    try {
      const entries = await this.gateway.list(root)
      for (const entry of entries) {
        if (epoch !== this.epoch) return
        let error: string | null = null,
          face: FontFace | undefined
        try {
          face = await this.loader(this.family(entry.id), await this.gateway.read(entry.id, root))
        } catch {
          error = '字体无法加载，使用回退字体'
        }
        if (epoch !== this.epoch) return
        if (face) {
          document.fonts.add(face)
          this.faces.set(entry.id, face)
        }
        this.publish({ entries: [...this.snapshot.entries, { ...entry, loaded: !!face, error }] })
      }
    } catch (e) {
      if (epoch === this.epoch) this.publish({ error: String(e) })
    } finally {
      if (epoch === this.epoch) {
        this.publish({ loading: false })
        this.apply()
      }
    }
  }
  async importFiles(files: readonly File[]): Promise<void> {
    if (this.importing) throw Error('请等待字体导入完成')
    if (files.length > 30) throw Error('一次最多导入30个字体文件')
    const epoch = this.epoch
    this.importing = true
    this.publish({ error: null, loading: true })
    try {
      for (const file of files) {
        if (epoch !== this.epoch) throw Error('日记目录已切换，请在当前目录重新导入')
        if (!/\.(ttf|otf|woff2?)$/i.test(file.name) || !file.size || file.size > 20 * 1024 * 1024)
          throw Error(`${file.name}：仅支持非空且不超过20MiB的TTF/OTF/WOFF/WOFF2；ZIP请先手动解压`)
        const buffer = await file.arrayBuffer()
        const face = await this.loader('DiaryFontValidation', buffer)
        // Validation face is never registered; imports contain data only.
        void face
        if (epoch !== this.epoch) throw Error('日记目录已切换，导入已取消')
        await this.gateway.import(file.name, new Uint8Array(buffer), this.root)
      }
    } catch (error) {
      if (epoch === this.epoch) this.publish({ error: String(error) })
      throw error
    } finally {
      this.importing = false
      if (epoch === this.epoch) {
        const error = this.snapshot.error
        const previousEpoch = this.epoch
        await this.load()
        if (error && this.epoch === previousEpoch + 1) this.publish({ error })
      }
    }
  }
  async remove(id: string): Promise<void> {
    const epoch = this.epoch
    await this.gateway.remove(id, this.root)
    if (epoch !== this.epoch) return
    const face = this.faces.get(id)
    if (face) document.fonts.delete(face)
    this.faces.delete(id)
    const choices = { ...this.snapshot.choices }
    for (const target of ['ui', 'content'] as const)
      if (choices[target] === id) choices[target] = 'default'
    FontPreferences.save(this.storage, choices)
    this.publish({ entries: this.snapshot.entries.filter((f) => f.id !== id), choices })
    this.apply()
  }
  private clearFaces() {
    for (const face of this.faces.values()) document.fonts.delete(face)
    this.faces.clear()
  }
  reset() {
    this.root = undefined
    this.epoch++
    this.clearFaces()
    this.publish({ entries: [], loading: false, error: null })
    this.apply()
  }
}
