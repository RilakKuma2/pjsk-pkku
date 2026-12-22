// Run from the package root so paths containing spaces work without shell quoting.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const args = process.argv.slice(2)
const cmd = args[0] === 'display' ? 'display' : 'measure'
if (cmd === 'display') args.shift()
const child = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/adb/' + cmd + '.ts', ...args], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  stdio: 'inherit',
})
if (child.error) console.error(child.error.message)
process.exitCode = child.status ?? 1
