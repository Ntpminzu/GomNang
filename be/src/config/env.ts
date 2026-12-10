/**
 * Cấu hình đọc từ biến môi trường. Thiếu thứ bắt buộc thì dừng ngay lúc khởi động,
 * thay vì chạy được nửa chừng rồi hỏng ở request đầu tiên.
 */

import { DEFAULT_GUARD_RUNTIME, type GuardRuntimeOptions } from '../modules/chat/chat.guard-runtime.ts'
import { DEFAULT_JUDGE_OPTIONS, type JudgeOptions } from '../modules/chat/chat.guard-context.ts'
import { isJudgeModel, JUDGE_TEMPLATE_HASHES } from '../modules/chat/chat.guard-types.ts'

export type Config = {
  agent: { enabled: boolean; model: string; timeoutMs: number }
  chatGuard: { classifierUrl: string | null; classifierRevision: string | null; runtime: GuardRuntimeOptions; judge: JudgeOptions }
  port: number
  env: 'development' | 'production' | 'test'
  jwtSecret: string
  /** `null` = database chỉ nằm trong RAM, tắt là mất (dùng cho test). */
  dataDir: string | null
  databaseUrl?: string
  devLoginEnabled: boolean
  seedOnEmpty: boolean
  ollamaBaseUrl: string
  ollamaModel: string
  ollamaEmbeddingModel: string
  ollamaChatThink: boolean
  google?: { clientId: string; clientSecret: string; origin: string }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const integer = (name: string, fallback: number, min = 1, max = 300_000) => {
    const value = env[name] === undefined ? fallback : Number(env[name])
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(name + ' không hợp lệ.')
    return value
  }
  const revision = env.CHAT_CLASSIFIER_REVISION || null
  if (revision && !/^[a-f0-9]{40}$/.test(revision)) throw new Error('CHAT_CLASSIFIER_REVISION không hợp lệ.')
  const classifierUrl = env.CHAT_CLASSIFIER_URL || null
  if (classifierUrl) {
    const url = new URL(classifierUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('CHAT_CLASSIFIER_URL không hợp lệ.')
  }
  const judgeModel = env.CHAT_JUDGE_MODEL || DEFAULT_JUDGE_OPTIONS.model
  if (!isJudgeModel(judgeModel)) throw new Error('CHAT_JUDGE_MODEL không hợp lệ.')
  const keepAlive = env.CHAT_JUDGE_KEEP_ALIVE ?? '5m'
  if (!/^(?:0|[1-9][0-9]{0,2}[smh])$/.test(keepAlive)) throw new Error('CHAT_JUDGE_KEEP_ALIVE không hợp lệ.')
  const nodeEnv = env.NODE_ENV === 'production' ? 'production' : env.NODE_ENV === 'test' ? 'test' : 'development'
  const ollamaModel = env.OLLAMA_MODEL || 'qwen3:4b'

  const jwtSecret = env.JWT_SECRET ?? ''
  if (jwtSecret.length < 32) {
    throw new Error(
      'JWT_SECRET thiếu hoặc ngắn hơn 32 ký tự. Chép be/.env.example thành be/.env rồi điền giá trị.',
    )
  }

  const port = Number(env.PORT ?? 4000)
  if (!Number.isInteger(port) || port <= 0) throw new Error(`PORT không hợp lệ: ${env.PORT}`)
  let google: Config['google']
  if (env.GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_SECRET) {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.FRONTEND_ORIGIN) throw new Error('Google cần GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET và FRONTEND_ORIGIN.')
    const origin = new URL(env.FRONTEND_ORIGIN)
    if (origin.origin !== env.FRONTEND_ORIGIN || origin.username || origin.password || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)))) throw new Error('FRONTEND_ORIGIN phải là origin HTTPS hoặc HTTP localhost, không có path.')
    google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, origin: origin.origin }
  }

  return {
    agent: {
      enabled: env.AGENT_ENABLED === 'true',
      model: env.AGENT_MODEL?.trim() || ollamaModel,
      timeoutMs: integer('AGENT_TIMEOUT_MS', 120_000),
    },
    chatGuard: {
      classifierUrl: classifierUrl?.replace(/\/$/, '') ?? null, classifierRevision: revision,
      runtime: { ...DEFAULT_GUARD_RUNTIME,
        classifierMs: integer('CHAT_CLASSIFIER_TIMEOUT_MS', DEFAULT_GUARD_RUNTIME.classifierMs),
        judgeMs: integer('CHAT_JUDGE_TIMEOUT_MS', DEFAULT_GUARD_RUNTIME.judgeMs),
        totalMs: integer('CHAT_GUARD_TIMEOUT_MS', DEFAULT_GUARD_RUNTIME.totalMs, 1, 299_999),
        queueWaitMs: integer('CHAT_GUARD_QUEUE_WAIT_MS', DEFAULT_GUARD_RUNTIME.queueWaitMs),
      },
      judge: { ...DEFAULT_JUDGE_OPTIONS, model: judgeModel, templateHash: JUDGE_TEMPLATE_HASHES[judgeModel], keepAlive,
        contextTokens: integer('CHAT_JUDGE_CONTEXT_TOKENS', DEFAULT_JUDGE_OPTIONS.contextTokens, 1024, 32768),
        outputTokens: integer('CHAT_JUDGE_MAX_OUTPUT_TOKENS', DEFAULT_JUDGE_OPTIONS.outputTokens, 64, 512),
        numGpu: integer('CHAT_JUDGE_NUM_GPU', -1, -1, 100),
      },
    },
    port,
    google,
    env: nodeEnv,
    jwtSecret,
    dataDir: env.DATA_DIR || '.data/pglite',
    databaseUrl: env.DATABASE_URL || undefined,
    devLoginEnabled: nodeEnv !== 'production' && env.ENABLE_DEV_LOGIN !== 'false',
    seedOnEmpty: env.SEED_ON_EMPTY !== 'false',
    ollamaBaseUrl: (env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
    ollamaModel,
    ollamaEmbeddingModel: env.OLLAMA_EMBEDDING_MODEL || 'qwen3-embedding:0.6b',
    ollamaChatThink: env.OLLAMA_CHAT_THINK !== 'false',
  }
}
