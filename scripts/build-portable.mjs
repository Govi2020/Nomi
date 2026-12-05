import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'

if (process.platform !== 'win32') {
  throw new Error('The single-file portable build is currently supported on Windows only.')
}

const root = resolve(import.meta.dirname, '..')
const npm = 'npm.cmd'

function run(args) {
  const result = spawnSync(npm, args, { cwd: root, stdio: 'inherit', shell: true })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(['run', 'build:backend'])
run(['run', 'tauri:build', '--', '--no-bundle'])

const source = resolve(root, 'src-tauri/target/release/nomi.exe')
const output = resolve(root, process.env.NOMI_PORTABLE_OUTPUT || 'build/portable/Nomi.exe')
mkdirSync(dirname(output), { recursive: true })
copyFileSync(source, output)
console.log(`Portable executable: ${output} (${(statSync(output).size / 1024 / 1024).toFixed(1)} MiB)`)
