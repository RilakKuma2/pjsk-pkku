import { readFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { commands, guides } from './commands'

const server = new McpServer(
  { name: 'pjsk-pkku', version: '1.0.0' },
  {
    instructions:
      'Draw an editable Project Sekai profile on a local board, 1830×813 with top-left origin. Call pkku_help for the 33 colors and stroke glyphs. Guide setup one step at a time using pkku://guides/AGENTS.md. After setup for a new reference-based design, ask for the source image and wait unless the user already attached or selected it. Never choose an unrelated inbox file. For portraits, prioritize hair contours and eyes. Default to font 1 paste-only layers, no dragging or manual settings. Explain one paste per layer, default 149, lower on request, 150 absolute maximum. Inspect the PNG before editing.',
  },
)
// Expose only the bundled guides, never arbitrary local paths.
for (const [name, path] of Object.entries(guides)) {
  const uri = 'pkku://guides/' + name
  server.registerResource(name, uri, { mimeType: 'text/markdown' }, async () => ({
    contents: [{ uri, mimeType: 'text/markdown', text: readFileSync(path, 'utf8') }],
  }))
}
for (const [name, command] of commands) {
  server.registerTool(
    'pkku_' + name,
    { description: command.description, inputSchema: command.schema },
    async (args: unknown) => {
      const { result, image } = await command.run(args)
      if (name === 'help') result.guides = Object.keys(guides).map((file) => 'pkku://guides/' + file)
      const text = { type: 'text' as const, text: JSON.stringify(result) }
      return {
        content: image
          ? [text, { type: 'image' as const, mimeType: 'image/png', data: image.toString('base64') }]
          : [text],
      }
    },
  )
}
await server.connect(new StdioServerTransport())
