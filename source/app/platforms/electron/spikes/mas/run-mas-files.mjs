// Mac App Store file access (docs/implementation_plan/mac_app_store_packaging.md §4.1), on real temp files. A folder
// without write permission stands in for the sandbox: the file may be written, nothing may be created beside it.
import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const { writeFileSafely, commitInPlace } = await import('../../pdf-sync/pdf-annotation-export.ts')

let passed = 0
async function check(name, run) {
  await run()
  passed++
  console.log(`ok - ${name}`)
}

const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'mas-spike-'))
const dir = path.join(root, 'locked')
await fsp.mkdir(dir)
const file = path.join(dir, 'book.pdf')
await fsp.writeFile(file, 'ORIGINAL')
await fsp.chmod(dir, 0o555)

try {
  await check('outside MAS a folder that refuses new files still fails and leaves the file', async () => {
    process.mas = undefined
    await assert.rejects(writeFileSafely(file, Buffer.from('ORIGINAL+A')))
    assert.equal(await fsp.readFile(file, 'utf8'), 'ORIGINAL')
  })
  process.mas = true
  await check('an incremental update is appended to the same file', async () => {
    const inode = (await fsp.stat(file)).ino
    await writeFileSafely(file, Buffer.from('ORIGINAL+A'))
    assert.equal(await fsp.readFile(file, 'utf8'), 'ORIGINAL+A')
    assert.equal((await fsp.stat(file)).ino, inode)
  })
  await check('other content replaces the file, shorter included', async () => {
    await writeFileSafely(file, Buffer.from('NEW'))
    assert.equal(await fsp.readFile(file, 'utf8'), 'NEW')
  })
  await check('a failed append truncates back to the original bytes', async () => {
    const temp = path.join(root, 'temp')
    const big = Buffer.alloc(3 * 1024 * 1024, 1)
    await fsp.writeFile(temp, Buffer.concat([Buffer.from('NEW'), big]))
    const open = fsp.open
    let writes = 0
    fsp.open = async (...args) => {
      const handle = await open(...args)
      if (args[1] === 'r+') {
        const write = handle.write.bind(handle)
        handle.write = (...a) => (++writes > 1 ? Promise.reject(new Error('disk full')) : write(...a))
      }
      return handle
    }
    try {
      await assert.rejects(commitInPlace(temp, file), /disk full/)
    } finally {
      fsp.open = open
    }
    assert.equal(await fsp.readFile(file, 'utf8'), 'NEW')
  })
} finally {
  await fsp.chmod(dir, 0o755)
  await fsp.rm(root, { recursive: true, force: true })
}
console.log(`${passed} passed`)
