import { cancelNetwork } from '@/infrastructure/EchoNetwork'
import { SidecarSession } from './SidecarSession'
import { decodeFootprints, emptyFootprints, type Footprints } from '@/domain/Footprints'
import { decodeEcho, emptyEcho, type EchoDocument } from '@/domain/Echo'
import { nativeSidecars, type SidecarGateway } from '@/infrastructure/SidecarGateway'

export class JournalSidecars {
  private root = ''
  readonly jobs = new Map<
    string,
    { id: string; date: string; completion: Promise<void>; stopped: boolean }
  >()
  private footprintSession: SidecarSession<Footprints> | null = null
  private readonly echoes = new Map<string, SidecarSession<EchoDocument>>()
  private readonly gateway: SidecarGateway
  constructor(gateway: SidecarGateway = nativeSidecars) {
    this.gateway = gateway
  }

  select(root: string) {
    if (this.root === root) return
    this.root = root
    this.footprintSession = null
    this.echoes.clear()
  }

  footprints() {
    return (this.footprintSession ??= new SidecarSession(
      this.gateway,
      this.root,
      null,
      emptyFootprints,
      decodeFootprints,
    ))
  }

  echo(date: string) {
    let session = this.echoes.get(date)
    if (session) return session
    session = new SidecarSession(this.gateway, this.root, date, emptyEcho, decodeEcho)
    for (const [key, cached] of this.echoes) {
      if (this.echoes.size < 16) break
      if (
        !cached.getSnapshot().dirty &&
        !cached.getSnapshot().saving &&
        !cached.getSnapshot().loading
      )
        this.echoes.delete(key)
    }
    this.echoes.set(date, session)
    return session
  }

  dirty() {
    return this.jobs.size > 0 || this.sessions().some((session) => session.getSnapshot().dirty)
  }
  async flush() {
    const results = await Promise.all(this.sessions().map((session) => session.flush()))
    return results.every(Boolean)
  }
  async stopAll(date?: string) {
    const running = [...this.jobs.values()].filter((job) => !date || job.date === date)
    for (const job of running) job.stopped = true
    await Promise.all(running.map((job) => cancelNetwork(job.id).catch(() => {})))
    await Promise.allSettled(running.map((job) => job.completion))
  }
  async prepareDate(date: string) {
    await this.stopAll(date)
    const store = this.echoes.get(date)
    if (store && !(await store.flush()))
      throw new Error(store.getSnapshot().error ?? '请先保存回响')
  }
  refreshDate(date: string) {
    void this.echoes.get(date)?.load()
  }
  setSuspended(value: boolean) {
    for (const session of this.sessions()) session.suspend(value)
  }
  error() {
    return (
      this.sessions()
        .find((session) => session.getSnapshot().error)
        ?.getSnapshot().error ?? null
    )
  }
  private sessions() {
    return [...(this.footprintSession ? [this.footprintSession] : []), ...this.echoes.values()]
  }
}
