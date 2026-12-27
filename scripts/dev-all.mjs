import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { loadConfig } from '../be/src/config/env.ts'

const windows = process.platform === 'win32'
const owned = new Set()

function stop(code, message) {
  if (message) console.error('[LỖI]', message)
  for (const child of [...owned].reverse()) {
    if (!child.pid || child.exitCode !== null || child.signalCode) continue
    if (windows) {
      const result = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true })
      if (result.status !== 0) console.warn('Không dừng được PID', child.pid)
    } else {
      try { process.kill(-child.pid, 'SIGTERM') } catch (err) { if (err.code !== 'ESRCH') console.warn(err.message) }
    }
  }
  process.exit(code)
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop(0))

function start(name, command, args, extraEnv = {}) {
  console.log('[Khởi động]', name)
  // Tách nhóm để Ctrl+C tới launcher trước khi tiến trình cha của mỗi dịch vụ thoát.
  const child = spawn(command, args, {
    env: { ...process.env, ...extraEnv }, detached: true, windowsHide: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  owned.add(child)
  child.once('error', err => stop(1, name + ' — ' + err.message))
  child.once('exit', (code, signal) => stop(1, name + ' đã dừng (' + (signal ?? code) + ')'))
}

function npm(name, script, env) {
  start(name, process.execPath, [process.env.npm_execpath, 'run', script], env)
}

async function ensure(name, url, ready, launch) {
  const deadline = Date.now() + 180_000
  let started = false
  let lastError
  do {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
      const body = await response.text()
      if (response.ok && ready(body)) {
        console.log('[OK]', name, started ? '' : '(đang chạy)')
        return
      }
      lastError = 'HTTP ' + response.status + ' — chưa sẵn sàng hoặc sai dịch vụ'
    } catch (err) {
      lastError = err.cause?.code ?? err.message
      if (!started && lastError === 'ECONNREFUSED') {
        launch()
        started = true
      }
    }
    await delay(1000)
  } while (Date.now() < deadline)
  throw new Error(name + ' ' + url + ' — ' + lastError)
}

async function warm(base, model, embedding = false) {
  console.log('[Nạp]', model)
  const response = await fetch(base + (embedding ? '/api/embed' : '/api/generate'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, keep_alive: '30m', ...(embedding ? { input: 'GomNang' } : { prompt: '', stream: false }) }),
    signal: AbortSignal.timeout(180_000),
  })
  const data = await response.json()
  if (!response.ok || !(embedding ? data.embeddings?.[0]?.length : data.done)) {
    throw new Error(model + ' — ' + (data.error ?? 'Nạp model thất bại'))
  }
  console.log('[OK]', model)
}

async function main() {
  const config = loadConfig({ ...parseEnv(readFileSync('be/.env', 'utf8')), ...process.env })
  const { ollamaBaseUrl: base, chatGuard, port } = config
  const api = 'http://127.0.0.1:' + port
  const guard = chatGuard.classifierUrl || 'http://127.0.0.1:4010'
  const web = 'http://localhost:3000'
  await ensure('Ollama', base + '/api/tags', body => Array.isArray(JSON.parse(body).models), () => {
    const url = new URL(base)
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Không kết nối được ' + base)
    start('Ollama', 'ollama', ['serve'], { OLLAMA_HOST: url.host })
  })
  const models = new Set([config.ollamaModel, chatGuard.judge.model])
  if (config.agent.enabled) models.add(config.agent.model)
  for (const model of models) await warm(base, model)
  await warm(base, config.ollamaEmbeddingModel, true)

  await ensure('Prompt Guard', guard + '/health/ready', body => {
    const health = JSON.parse(body)
    return health.status === 'ready' && (!chatGuard.classifierRevision || health.revision === chatGuard.classifierRevision)
  }, () => {
    if (!/^http:\/\/(localhost|127\.0\.0\.1):4010$/.test(guard)) throw new Error('Không kết nối được ' + guard)
    npm('Prompt Guard', 'guard:start')
  })
  await ensure('Backend + DB', api + '/health', body => {
    const health = JSON.parse(body)
    return health.status === 'ok' && health.db === 'ok'
  }, () => npm('Backend', 'dev:be', { CHAT_CLASSIFIER_URL: guard }))
  await ensure('Frontend', web + '/', body => /<title>GOM NẮNG/i.test(body),
    () => npm('Frontend', 'dev:fe', { PORT: '3000', API_ORIGIN: process.env.API_ORIGIN || api }))
  console.log('GomNang sẵn sàng — ' + web)
  if (owned.size) console.log('Ctrl+C để dừng các dịch vụ vừa khởi động.')
}

main().catch(err => stop(1, err.message))
