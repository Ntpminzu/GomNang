import { createHash } from 'node:crypto'
import { canPledgeForProject, canViewProject } from '@gomnang/domain/rules.ts'
import { isMoneyNeedOpen, isProjectOpenForMoney } from '@gomnang/domain/money-transfer.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { insertFile } from '../transparency/transparency.repository.ts'
import type { ContributionsDeps } from './contributions.types.ts'
import { projectNotFound } from './contributions.service.ts'
import type { parseMoneyMetadata } from './money-contributions.schema.ts'
import type { MoneyProofUpload } from './money-contributions.upload.ts'
import { findExistingDeclaration, firstReceipt, insertDeclaration, insertFirstProof } from './money-contributions.repository.ts'

const acceptingError = () => new HttpError(409, 'PROJECT_NOT_ACCEPTING', 'Hiện không thể tiếp nhận khoản khai báo.')

export async function declareMoneyContribution(deps: ContributionsDeps, projectId: string, actor: UserRow, key: string,
  metadata: ReturnType<typeof parseMoneyMetadata>, proof: MoneyProofUpload) {
  const { needItemId, amountVnd, anonymous, transactionCode, transferTime } = metadata
  const sha256 = createHash('sha256').update(proof.bytes).digest('hex')
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([needItemId, amountVnd, anonymous, transactionCode ?? null, transferTime, sha256]))
    .digest('hex')

  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    if (!project || !canViewProject(project, actor)) throw projectNotFound()
    ensure(canPledgeForProject(project, actor))
    if (project.hiddenAt) throw acceptingError()

    const existing = await findExistingDeclaration(tx, projectId, actor.id, key)
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'Lượt gửi này có dữ liệu khác lần gửi trước.')
      return firstReceipt(existing)
    }
    if (!isProjectOpenForMoney(project.status, false)) throw acceptingError()
    const current = await deps.contributions.lockNeedWithTotals(tx, needItemId, projectId)
    if (!current) throw new HttpError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục nhu cầu trong dự án.')
    if (!isMoneyNeedOpen(current.totals)) throw acceptingError()

    const declaration = await insertDeclaration(tx, {
      projectId, needItemId, contributorId: actor.id, amountVnd, anonymous,
      idempotencyKey: key, requestFingerprint: fingerprint,
    })
    const file = await insertFile(tx, { projectId, uploadedBy: actor.id, mime: proof.mime, name: proof.name,
      size: proof.bytes.length, data: proof.bytes, purpose: 'money_proof_original',
    })
    await insertFirstProof(tx, {
      projectId, contributionId: declaration.id, submissionNo: 1, originalFileId: file.id, sha256,
      transactionCode: transactionCode ?? null, transferTime, submittedAt: declaration.submittedAt,
    })
    return firstReceipt(declaration)
  })
}
