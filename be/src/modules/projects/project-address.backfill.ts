import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import { ADMINISTRATIVE_AREA_VERSION, resolveLegacyAddress } from '@gomnang/domain/administrative-areas.ts'
import { ADDRESS_DETAIL_MAX } from '@gomnang/domain/project-address.ts'
import type { Db, Exec } from '../../infrastructure/database/client.ts'
import { projects } from '../../infrastructure/database/schema.ts'

type LegacyProject = { id: string; location: string }

/** A manual edit between reading and writing wins, even if it still hasn't set the ward. */
export async function fillLegacyProjectAddress(exec: Exec, project: LegacyProject, wardCode: string, detail: string | null) {
  const [updated] = await exec.update(projects).set({ wardCode, addressDetail: detail }).where(and(
    eq(projects.id, project.id), isNull(projects.wardCode), isNull(projects.deletedAt), eq(projects.location, project.location),
  )).returning({ id: projects.id })
  return Boolean(updated)
}

export async function backfillProjectAddresses(db: Db, apply = false) {
  const report = {
    catalogVersion: ADMINISTRATIVE_AREA_VERSION,
    mode: apply ? 'apply' : 'preview',
    scanned: 0,
    ward_known: 0,
    province_only: 0,
    unknown: 0,
    incompleteDetail: 0,
    updated: 0,
    skipped: 0,
    reasons: { empty: 0, unrecognized: 0, ambiguous: 0, conflicting: 0 },
  }
  let afterId: string | undefined
  while (true) {
    const batch: LegacyProject[] = await db.select({ id: projects.id, location: projects.location }).from(projects).where(and(
      isNull(projects.wardCode), isNull(projects.deletedAt), afterId ? gt(projects.id, afterId) : undefined,
    )).orderBy(asc(projects.id)).limit(200)
    if (!batch.length) return report
    afterId = batch[batch.length - 1].id

    const updates = batch.flatMap((project) => {
      const match = resolveLegacyAddress(project.location)
      report.scanned++
      report[match.kind]++
      if (match.kind === 'unknown') report.reasons[match.reason]++
      if (match.kind !== 'ward_known') return []
      const detail = match.detail && match.detail.length <= ADDRESS_DETAIL_MAX ? match.detail : null
      if (!detail) report.incompleteDetail++
      return [{ project, wardCode: match.wardCode, detail }]
    })

    if (apply && updates.length) {
      const updated = await db.transaction(async (tx) => {
        let count = 0
        for (const row of updates) {
          if (await fillLegacyProjectAddress(tx, row.project, row.wardCode, row.detail)) count++
        }
        return count
      })
      report.updated += updated
      report.skipped += updates.length - updated
    }
  }
}
