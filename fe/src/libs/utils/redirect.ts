import { safeReturnPath } from '@gomnang/domain/auth.ts'

export { safeReturnPath as safeNext }
export const readNext = (): string | null => new URLSearchParams(globalThis.location?.search).get('next')
export const roleHome = (role: string) => role === 'admin' ? '/admin' : role === 'verifier' ? '/verify' : '/'

export type AdminDetail = 'project' | 'profile' | 'password'

export function adminArea(path: string): 'workspace' | AdminDetail | null {
  if (path === '/admin' || path.startsWith('/admin/')) return 'workspace'
  if (path !== '/projects/new' && /^\/projects\/[^/]+$/.test(path)) return 'project'
  if (/^\/u\/[^/]+$/.test(path)) return 'profile'
  if (path === '/change-password') return 'password'
  return null
}

export function postLoginPath(role: string, next: string | null | undefined): string {
  const target = next ? safeReturnPath(next) : roleHome(role)
  const path = target.split(/[?#]/, 1)[0]
  return role === 'admin' && !adminArea(path) ? roleHome(role) : target
}
