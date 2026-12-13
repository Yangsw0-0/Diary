import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../releases/', import.meta.url))
const current = JSON.parse(
  readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url)),
).version
const versions = readdirSync(root).filter((v) => /^v\d+\.\d+\.\d+$/.test(v))
assert.ok(versions.includes('v' + current), '缺少当前版本归档')
for (const dir of versions) {
  const version = dir.slice(1)
  const name = 'Diary_' + version + '_aarch64.zip'
  const path = join(root, dir, name)
  const sums = join(root, dir, 'SHA256SUMS.txt')
  assert.ok(
    lstatSync(join(root, dir)).isDirectory() &&
      lstatSync(path).isFile() &&
      lstatSync(sums).isFile(),
  )
  const hash = createHash('sha256').update(readFileSync(path)).digest('hex')
  assert.ok(
    readFileSync(sums, 'utf8')
      .split(/\r?\n/)
      .some((line) => line.trim() === hash + '  ' + name),
    '摘要不符 ' + name,
  )
  execFileSync('unzip', ['-tq', path])
  const plist = execFileSync('unzip', ['-p', path, 'Diary.app/Contents/Info.plist'])
  for (const [key, value] of Object.entries({
    CFBundleShortVersionString: version,
    CFBundleIdentifier: 'com.yangsw.diary',
  })) {
    assert.equal(
      execFileSync('plutil', ['-extract', key, 'raw', '-'], {
        input: plist,
        encoding: 'utf8',
      }).trim(),
      value,
    )
  }
  console.log(name, hash)
}
