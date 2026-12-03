import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function guardLaunchOptions(root: string, platform = process.platform, source: NodeJS.ProcessEnv = process.env) {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'LANG', 'LC_ALL', 'GUARD_CPU_THREADS', 'GUARD_MAX_WINDOWS', 'GUARD_MODEL_REVISION']) {
    if (source[key] !== undefined) env[key] = source[key]
  }
  Object.assign(env, { HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', GUARD_CACHE_DIR: source.GUARD_CACHE_DIR || join(root, '.cache', 'huggingface'), PYTHONUNBUFFERED: '1' })
  return { command: join(root, '.venv', platform === 'win32' ? 'Scripts' : 'bin', platform === 'win32' ? 'python.exe' : 'python'),
    args: ['-m', 'uvicorn', 'guard_service.app:app', '--host', '127.0.0.1', '--port', '4010', '--workers', '1', '--no-access-log'], cwd: root, env }
}
export function startChatGuard() {
  const root = fileURLToPath(new URL('../services/prompt-guard/', import.meta.url))
  const launch = guardLaunchOptions(root)
  const manifest = JSON.parse(readFileSync(join(root, 'model-manifest.json'), 'utf8')) as { model: string; revision: string }
  const cache = join(launch.env.GUARD_CACHE_DIR!, 'models--' + manifest.model.replace('/', '--'), 'snapshots', manifest.revision)
  if (!/^[a-f0-9]{40}$/.test(manifest.revision) || !existsSync(launch.command) || !existsSync(join(cache, 'config.json')) || !existsSync(join(cache, 'model.safetensors'))) throw new Error('GUARD_NOT_PREPARED: follow services/prompt-guard/README.md; startup never installs/downloads.')
  const child = spawn(launch.command, launch.args, { cwd: launch.cwd, env: launch.env, windowsHide: true, stdio: 'inherit' })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { if (child.exitCode === null) child.kill(signal) })
  child.once('error', () => { console.error('GUARD_START_FAILED'); process.exitCode = 1 })
  child.once('exit', code => { process.exitCode = code ?? 1 })
  return child
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startChatGuard()
