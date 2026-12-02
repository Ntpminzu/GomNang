import { PUBLIC_PROJECT_STATUSES, type AuditEntry, type ProjectDetail, type ProjectDetailData } from './types.ts'
import { canViewProject, canViewReceipt, type Actor } from './rules.ts'
import { buildProjectPermissions, projectRefFromDetail, type ProjectDetailContext } from './project-permissions.ts'

export function filterPublicProjectAudit(entries: readonly AuditEntry[]): AuditEntry[] {
  return entries.filter((entry) => entry.entityType !== 'project' ||
    PUBLIC_PROJECT_STATUSES.includes(entry.toState as typeof PUBLIC_PROJECT_STATUSES[number]))
    .map((entry) => ({ ...entry, reason: entry.entityType === 'project' && entry.toState !== 'cancelled' ? null : entry.reason }))
}

/** Clone projection; raw rows/audit/snapshots remain available internally. */
export function projectDetailForViewer(data: ProjectDetailData, viewer: Actor | null, context: ProjectDetailContext = 'project'): ProjectDetail | null {
  const project = projectRefFromDetail(data)
  if ((context === 'admin' && viewer?.role !== 'admin') || !canViewProject(project, viewer)) return null
  const permissions = buildProjectPermissions(data, viewer, context)
  const { pendingMoneyContributionCount, ...detail } = data
  const audit = viewer?.role === 'user' && viewer.id === data.coordinator.id
    ? data.auditLog
    : data.auditLog.filter((entry) => !(entry.entityType === 'contribution' &&
      (entry.fromState === 'submitted' || entry.fromState === 'needs_info')))
  return { ...detail, moderation: data.moderation ?? null, permissions,
    expenses: data.expenses.map((expense) => canViewReceipt({ expenseStatus: expense.status }, project, viewer)
      ? expense : { ...expense, receipt: null, receiptUrl: null }),
    ...(viewer?.id === data.coordinator.id && pendingMoneyContributionCount !== undefined ? { pendingMoneyContributionCount } : {}),
    payout: permissions.view.payout ? data.payout : null,
    latestAssessment: permissions.view.assessment ? data.latestAssessment : null,
    rejectionReason: permissions.view.privateDossier ? data.rejectionReason : null,
    auditLog: permissions.view.privateDossier ? audit.map((entry) => ({ ...entry })) : filterPublicProjectAudit(audit),
  }
}
