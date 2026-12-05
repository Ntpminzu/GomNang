import type { UserRow } from '@gomnang/domain/types.ts'

export const agentFixtureIds = {
  user: '81b79ede-7627-4a37-9639-b41792b84bcc',
  verifier: '57c6ffde-e10a-4eac-8881-7fcab07fbd35',
  admin: '95618f2d-78f6-4d41-b0ea-fd7da604ec76',
  hidden: '9b521166-4e19-497b-b19e-e675e9d17e86',
  legacy: 'bb4d433b-769e-425d-92e6-58c9121ceb2a',
}

const actor = (role: 'user' | 'verifier' | 'admin') => ({
  id: agentFixtureIds[role], role, displayName: role, email: `${role}@example.test`,
  identityVerified: false,
}) satisfies UserRow

export const agentFixtures = {
  guest: null, user: actor('user'), verifier: actor('verifier'), admin: actor('admin'),
  hidden: { id: agentFixtureIds.hidden, hiddenAt: '2026-12-05T00:00:00Z' },
  legacy: { kind: 'verification', projectId: agentFixtureIds.legacy, expectedSubmissionNo: null },
} as const

export function fixtureToolCall(name: string, args: Record<string, unknown>) {
  return { function: { name, arguments: args } }
}
