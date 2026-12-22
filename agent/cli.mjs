import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tsImport } from 'tsx/esm/api'

function input(args) {
  if (!args.length) return {}
  let raw
  if (args.length === 2 && args[0] === '--file') raw = readFileSync(args[1], 'utf8')
  else if (args.length === 1 && args[0] === '-') raw = readFileSync(0, 'utf8')
  else if (args.length === 1 && !args[0].startsWith('--')) raw = args[0]
  else throw Error('JSON 한 개, --file 요청.json 또는 표준 입력 - 중 하나를 지정하세요.')
  return JSON.parse(raw.replace(/^\uFEFF/, ''))
}

function savePreview(workDir, image) {
  const folder = resolve(workDir, 'previews')
  mkdirSync(folder, { recursive: true })
  const path = resolve(folder, createHash('sha256').update(image).digest('hex').slice(0, 24) + '.png')
  try {
    writeFileSync(path, image, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST' || !readFileSync(path).equals(image)) throw error
  }
  return path
}

async function main([name, ...args]) {
  const { commands, workDir } = await tsImport('./mcp/commands.ts', import.meta.url)
  if (!name || name === '--help' || name === '-h') {
    console.log(
      'node cli.mjs <명령> [JSON | --file 요청.json | -]\n' +
        [...commands.keys()].join('  ') +
        '\n명령별 입력 항목은 node cli.mjs <명령> --help 로 확인하세요.',
    )
    return
  }
  const command = commands.get(name)
  if (!command) throw Error('알 수 없는 명령입니다. node cli.mjs --help 로 목록을 확인하세요.')
  if (args.length === 1 && args[0] === '--help') {
    console.log(
      JSON.stringify({
        command: name,
        description: command.description,
        fields: Object.keys(command.schema.shape),
      }),
    )
    return
  }
  const { result, image } = await command.run(input(args))
  if (name === 'help') result.commands = [...commands.keys()]
  if (image) {
    try {
      result.preview = savePreview(workDir, image)
    } catch (e) {
      // A mutation may already have succeeded. Preserve its revision in the response.
      result.previewError = String(e)
      process.exitCode = 1
    }
  }
  if (result.errors?.length) process.exitCode = 1
  console.log(JSON.stringify(result))
}

main(process.argv.slice(2)).catch((error) => {
  console.error(JSON.stringify({ error: error.issues?.slice(0, 5) ?? error.message ?? String(error) }))
  process.exitCode = 1
})
