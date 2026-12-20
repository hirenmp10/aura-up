// A local stand-in for an OpenAI-compatible provider (Groq, Gemini, Ollama...). Synthetic answers only: it proves the
// gateway -> adapter -> app path works without any real AI service or key. Every answer says it is a stub.
import { createServer } from 'node:http'

export const STUB_TEXT = 'Synthetic stub reply via the OpenAI-compatible adapter (not a real AI): keep today short, then rest.'

export function startOpenAIStub(port = Number(process.env.STUB_PORT ?? 54431)) {
  const seen = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) { res.writeHead(404).end(); return }
      const body = JSON.parse(raw || '{}')
      // Only the shape is recorded; the request content is not stored.
      seen.push({ model: body.model, schema: body.response_format?.json_schema?.name, strict: body.response_format?.json_schema?.strict, auth: req.headers.authorization ? 'present' : 'absent' })
      const content = JSON.stringify({ text: STUB_TEXT, followUps: ['What did you train yesterday?'], actions: [] })
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'stub', object: 'chat.completion', model: body.model,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
      }))
    })
  })
  return new Promise((resolve) => server.listen(port, '0.0.0.0', () => resolve({ server, seen, port })))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startOpenAIStub()
  console.log(`OpenAI-compatible stub on 0.0.0.0:${port}`)
}
