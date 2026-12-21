// A disposable stand-in for an AI provider's Messages endpoint. Local only, synthetic answers, nothing leaves the machine.
// "hold" mode accepts a request and never answers, so a test can cancel it. "answer" mode replies at once.
// Tests wait on events (received, aborted, answered), never on fixed sleeps.
import { createServer } from 'node:http'
import { performance } from 'node:perf_hooks'

export const STUB_ANSWER = 'Synthetic stub answer: keep sessions short and enjoyable.'

const message = () => ({
  id: 'msg_stub', type: 'message', role: 'assistant', model: 'synthetic-model', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify({ text: STUB_ANSWER, followUps: [], actions: [] }) }],
  usage: { input_tokens: 1, output_tokens: 1 },
})

export function createProviderStub({ holdLimitMs = 60_000 } = {}) {
  let mode = 'hold'
  const count = { received: 0, aborted: 0, answered: 0, expired: 0 }
  // Capture when the event happens, even if the test is awaiting the UI or an RPC.
  const times = { received: [], aborted: [], answered: [], expired: [] }
  const waiting = []
  const sockets = new Set()
  const timers = new Set()

  const bump = (name) => {
    times[name].push(performance.now())
    count[name]++
    for (const w of [...waiting]) if (w.name === name && count[name] >= w.n) { waiting.splice(waiting.indexOf(w), 1); clearTimeout(w.timer); w.resolve(count[name]) }
  }

  const server = createServer((req, res) => {
    // The request body is read and dropped. It is never stored or printed.
    req.resume()
    if (req.method !== 'POST' || !/\/v1\/messages$/.test(req.url ?? '')) {
      res.writeHead(404).end()
      return
    }
    bump('received')
    if (mode === 'answer') {
      res.writeHead(200, { 'content-type': 'application/json', 'request-id': 'req_stub_synthetic' })
      res.end(JSON.stringify(message()), () => bump('answered'))
      return
    }
    // A client that goes away before the response ends closes the connection: that is the cancellation signal.
    res.on('close', () => { if (!res.writableEnded) bump('aborted') })
    const timer = setTimeout(() => { timers.delete(timer); bump('expired'); res.destroy() }, holdLimitMs)
    timers.add(timer)
    res.on('close', () => { clearTimeout(timer); timers.delete(timer) })
  })
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)) })

  return {
    count, times,
    setMode: (m) => { mode = m },
    /** Resolves when `name` has happened `n` times in total; rejects after `ms`. */
    wait(name, n = 1, ms = 15_000) {
      if (count[name] >= n) return Promise.resolve(count[name])
      return new Promise((resolve, reject) => {
        const w = { name, n, resolve, timer: setTimeout(() => { waiting.splice(waiting.indexOf(w), 1); reject(new Error(`provider stub: no "${name}" event within ${ms} ms (counts ${JSON.stringify(count)})`)) }, ms) }
        waiting.push(w)
      })
    },
    listen: (port, host = '0.0.0.0') => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve) }),
    close() {
      for (const t of timers) clearTimeout(t)
      for (const s of sockets) s.destroy()
      return new Promise((resolve) => server.close(() => resolve()))
    },
    address: () => server.address(),
  }
}
