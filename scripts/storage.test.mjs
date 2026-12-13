import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  existsSync,
  rmSync,
  linkSync,
  symlinkSync,
  utimesSync,
  truncateSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { plan, apply } from './storage.mjs'
function fixture(t) {
  mkdirSync('.cache/tmp', { recursive: true })
  const root = mkdtempSync(join(process.cwd(), '.cache/tmp/storage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function put(name, data = 'test') {
    const p = join(root, name)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, data)
    return p
  }
  return { root, put }
}
test('only remove known build products, keep bundles, releases, unknown files and linked data', (t) => {
  const { root, put } = fixture(t)
  put('src-tauri/target/CACHEDIR.TAG', 'Signature: 8a477f597d28d172789f06886806bc55')
  const file = put('src-tauri/target/debug/build/x.o')
  const keep = [
    'src-tauri/target/debug/bundle/macos/Diary.app/file',
    'releases/v1/app.zip',
    'src-tauri/target/debug/unknown',
    'notes/private.md',
    '.cache/native-test-diaries/Spark.json',
  ].map((p) => put(p))
  linkSync(file, join(root, 'another'))
  const report = plan(root)
  assert.equal(report.bytes, 0)
  apply(root, report)
  assert.ok(keep.every((p) => existsSync(p)))
  assert.ok(!existsSync(file))
  assert.equal(plan(root).entries.length, 0)
})
test('refuse unmarked target, diary files and redirected folders', (t) => {
  const { root, put } = fixture(t)
  put('src-tauri/target/debug/build/a')
  assert.throws(() => plan(root), /Cargo/)
  put('src-tauri/target/CACHEDIR.TAG', 'Signature: 8a477f597d28d172789f06886806bc55')
  put('dist/index.html')
  const file = put('dist/2026-01-01.md')
  assert.throws(() => plan(root), /受保护/)
  rmSync(file)
  symlinkSync(root, join(root, 'dist/redirect'))
  assert.throws(() => plan(root), /受保护/)
})
test('log retention applies only to old managed logs', (t) => {
  const { root, put } = fixture(t)
  const old = put('.cache/logs/diary-old.log')
  utimesSync(old, 1, 1)
  put('.cache/logs/diary-now.log')
  put('.cache/logs/other.log')
  assert.deepEqual(
    plan(root, true).entries.map((e) => e.p),
    [old],
  )
})
test('changes after preview prevent deletion', (t) => {
  const { root, put } = fixture(t)
  const file = put('dist/index.html')
  const report = plan(root)
  utimesSync(file, 1, 1)
  assert.throws(() => apply(root, report), /路径已变化/)
  assert.ok(existsSync(file))
})
test('large fresh log is retained while older overflow becomes eligible', (t) => {
  const { root, put } = fixture(t)
  const fresh = put('.cache/logs/diary-new.log')
  truncateSync(fresh, 100 * 1024 ** 2)
  const older = put('.cache/logs/diary-previous.log')
  const time = new Date(Date.now() - 2 * 86400000)
  utimesSync(older, time, time)
  assert.deepEqual(
    plan(root, true).entries.map((e) => e.p),
    [older],
  )
})
