import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, realpathSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { join, resolve, relative, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const targets = [
  '.cache/build/cargo-target',
  '.cache/cargo-target',
  '.cache/tauri-target',
  'src-tauri/target',
]
const frontend = [
  'dist',
  'node_modules/.vite',
  'node_modules/.vitest-cache',
  'node_modules/.tmp',
  '.cache/tmp/node-compile-cache',
  '.cache/diary-tmp/node-compile-cache',
]
// Abort the full plan before any deletion when a known data file is present.
const protectedName =
  /^(?:bundle|releases|assets-backup|notes|\.diary-trash|Echoes|Trash|\.diary-fonts|\.git)$|\.(?:app|zip|dmg|exe|pkg|msi|md|sqlite3?|db|bak|jsonl|tmp|nodes-backup|backup\.json)$|^(?:Nodes|WordCloud|Spark|Footprints|settings|display-preferences.v1)\.json$|^\.diary-/i
const cargoEntry =
  /^(?:build|deps|incremental|examples|\.fingerprint|\.cargo-(?:artifact-lock|build-lock|lock)|diary(?:\.d)?|libdiary_lib\.(?:rlib|a|d|dylib)|\.DS_Store)$/
const stat = (p) => lstatSync(p, { throwIfNoEntry: false })
function guard(root, p) {
  const s = stat(p)
  if (s && (s.isSymbolicLink() || realpathSync(p) !== p || s.dev !== stat(root).dev))
    throw Error('拒绝链接或跨卷路径 ' + p)
  return s
}
export function plan(root, logs = false) {
  root = realpathSync(root)
  const entries = [],
    kept = [],
    blocks = new Map(),
    candidates = new Map()
  function visit(p, base = p) {
    const s = lstatSync(p)
    if (
      s.isSymbolicLink() ||
      s.dev !== device ||
      (p !== join(root, 'node_modules/.tmp') && protectedName.test(basename(p))) ||
      (!s.isFile() && !s.isDirectory())
    )
      throw Error('遇到受保护或未知文件 ' + p)
    if (s.isDirectory()) for (const name of readdirSync(p)) visit(join(p, name), base)
    else {
      const item = blocks.get(s.ino) ?? { bytes: s.blocks * 512, links: s.nlink, base }
      item.links--
      blocks.set(s.ino, item)
    }
    if (!candidates.has(base)) candidates.set(base, 0)
    entries.push({ p, ino: s.ino, dir: s.isDirectory(), mtime: s.mtimeMs })
  }
  const device = stat(root).dev
  function cargo(p, level = 0) {
    guard(root, p)
    for (const name of readdirSync(p)) {
      const path = join(p, name)
      if (level === 0 && /^(?:aarch64-apple-darwin|x86_64-pc-windows-msvc)$/.test(name))
        cargo(path, 1)
      else if (level < 2 && ['debug', 'release'].includes(name)) cargo(path, 2)
      else if (level === 2 && cargoEntry.test(name)) visit(path)
      else if (level < 2 && ['.rustc_info.json', '.DS_Store'].includes(name)) visit(path)
      else kept.push(path)
    }
  }
  if (logs) {
    const dir = join(root, '.cache/logs')
    const managed = []
    if (guard(root, dir))
      for (const name of readdirSync(dir)) {
        const p = join(dir, name),
          s = lstatSync(p)
        if (/^diary-[\w.-]+\.log$/.test(name) && s.isFile())
          managed.push({ p, modified: s.mtimeMs, size: s.size })
      }
    let retained = 0
    for (const { p, modified, size } of managed.sort((a, b) => b.modified - a.modified)) {
      // Never prune fresh logs or the newest record for size alone.
      const age = Date.now() - modified
      if (
        age > 30 * 86400000 ||
        (age > 86400000 && retained > 0 && retained + size > 100 * 1024 ** 2)
      )
        visit(p)
      else retained += size
    }
  } else {
    for (const name of targets) {
      const p = join(root, name)
      if (!guard(root, p)) continue
      const tag = join(p, 'CACHEDIR.TAG')
      if (
        !guard(root, tag)?.isFile() ||
        !readFileSync(tag, 'utf8').startsWith('Signature: 8a477f597d28d172789f06886806bc55')
      )
        throw Error('缺少 Cargo 缓存标志 ' + p)
      cargo(p)
    }
    for (const name of frontend) {
      const p = join(root, name)
      if (guard(root, p)) {
        if (name === 'dist' && !guard(root, join(p, 'index.html'))?.isFile())
          throw Error('无法识别前端构建目录 ' + p)
        visit(p)
      }
    }
  }
  for (const b of blocks.values())
    if (!b.links) candidates.set(b.base, candidates.get(b.base) + b.bytes)
  const bytes = [...candidates.values()].reduce((a, b) => a + b, 0)
  return { entries, kept, bytes, candidates }
}
export function apply(root, report) {
  for (const { p, ino, dir, mtime } of report.entries) {
    const s = lstatSync(p)
    if (
      s.ino !== ino ||
      s.isSymbolicLink() ||
      (!dir && s.mtimeMs !== mtime) ||
      realpathSync(p) !== p ||
      relative(root, p).startsWith('..')
    )
      throw Error('路径已变化 ' + p)
    if (dir) rmdirSync(p)
    else unlinkSync(p)
  }
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.some((a) => !['--apply', '--logs'].includes(a))) throw Error('只支持 --logs 和 --apply')
  const report = plan(project, args.includes('--logs'))
  for (const [path, bytes] of report.candidates) console.log(bytes / 1024, 'KiB', path)
  console.log('保留', report.kept)
  console.log('候选文件及目录', report.entries.length, '预计释放 KiB', report.bytes / 1024)
  if (report.bytes > 10 * 1024 ** 3) console.warn('构建缓存超过 10 GiB')
  if (args.includes('--apply')) {
    if (process.platform === 'win32') throw Error('Windows 仅支持预览')
    const processes = execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8' })
    if (
      processes
        .split('\n')
        .some((line) => line.includes(project) && /\b(vite|vitest|tauri|tsc|vue-tsc)\b/.test(line))
    )
      throw Error('项目仍有开发任务运行')
    const ps = execFileSync('ps', ['-axo', 'comm='], { encoding: 'utf8' })
    if (
      /(?:^|\/)(?:cargo(?:-\S+)?|rustc|diary|tauri|vite|vitest|esbuild|rust-analyzer)$/im.test(ps)
    )
      throw Error('请先退出应用和构建进程')
    apply(project, report)
    console.log('已清理', report.entries.length, '项')
  }
}
