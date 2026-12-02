import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import type { DashboardSource } from '@gomnang/domain/dashboard.ts'
import { isMoneyReconciliationStatus } from '@gomnang/domain/money.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { contributions, expenses, projects } from '../../infrastructure/database/schema.ts'
import { loadChildren } from '../projects/projects.repository.ts'
import { toProjectRow } from '../projects/projects.mapper.ts'
import { toExpenseRow } from '../transparency/transparency.mapper.ts'
import { publicProjectCondition } from '../projects/projects.public.ts'
import { pendingMoneyCounts, privateMoneyRows, submittedMoneyCounts } from '../contributions/money-contributions.repository.ts'

/** Public profile is independent of private dashboard roles and never loads expenses. */
export async function sourceForPublicProfile(exec: Exec, userId: string): Promise<Omit<DashboardSource, 'expenses'>> {
  const contributed = exec.select({ id: contributions.projectId }).from(contributions).where(eq(contributions.contributorId, userId))
  const rows = await exec.select().from(projects).where(and(publicProjectCondition(),
    or(eq(projects.coordinatorId, userId), inArray(projects.id, contributed))))
  const children = await loadChildren(exec, rows.map((row) => row.id))
  return { projects: rows.map(toProjectRow), ...children }
}

/** Mọi dự án dính tới một người: điều phối, giữ tiền, từng góp sức, hoặc (người xác minh) đang chờ duyệt. */
export async function sourceFor(exec: Exec, user: Pick<UserRow, 'id' | 'role'>): Promise<DashboardSource> {
  const privateMoney = await privateMoneyRows(exec, user.id)
  const myMoneyProjectIds = [...new Set(privateMoney.map((row) => row.projectId))]
  const contributed = exec.select({ id: contributions.projectId }).from(contributions).where(eq(contributions.contributorId, user.id))
  const rows = await exec
    .select()
    .from(projects)
    .where(
      and(
        isNull(projects.deletedAt),
        or(
          eq(projects.coordinatorId, user.id),
          eq(projects.treasurerId, user.id),
          inArray(projects.id, contributed),
          myMoneyProjectIds.length ? inArray(projects.id, myMoneyProjectIds) : undefined,
          (user.role === 'verifier') ? eq(projects.status, 'pending_verification') : undefined,
        ),
      ),
    )
  const ids = rows.map((r) => r.id)
  const children = await loadChildren(exec, ids)
  const expenseRows = ids.length ? (await exec.select().from(expenses).where(inArray(expenses.projectId, ids))).map(toExpenseRow) : []
  const owned = rows.filter((project) => project.coordinatorId === user.id)
  const pendingMoney = await pendingMoneyCounts(exec, owned.map((project) => project.id))
  const submittedMoneyByProject = user.role === 'user'
    ? await submittedMoneyCounts(exec, owned.filter((project) => isMoneyReconciliationStatus(project.status)).map((project) => project.id), user.id)
    : undefined
  return { projects: rows.map(toProjectRow), ...children, expenses: expenseRows, privateMoney, pendingMoney, submittedMoneyByProject }
}
