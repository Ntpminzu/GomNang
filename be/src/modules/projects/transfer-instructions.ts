import { eq } from 'drizzle-orm'
import { findBank } from '@gomnang/domain/banks.ts'
import { isMoneyNeedOpen, isProjectOpenForMoney, type TransferUnavailableReason } from '@gomnang/domain/money-transfer.ts'
import type { ProjectDetail, UserRow } from '@gomnang/domain/types.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { projectTransferCodes, userTransferCodes } from '../../infrastructure/database/schema.ts'
import { latestPayoutVersion, samePayout } from './project-payout.repository.ts'

const code = (prefix: 'P' | 'U', value: bigint) => prefix + value.toString(36).toUpperCase().padStart(4, '0')

export async function getTransferState(exec: Exec, detail: ProjectDetail, currentPayout: ProjectDetail['payout'], user: UserRow | null) {
  const unavailable = (reason: TransferUnavailableReason, moneyContributionNeedIds: string[] = []) => ({
    transferInstructions: null, transferUnavailableReason: reason, moneyContributionNeedIds,
  })
  if (!isProjectOpenForMoney(detail.status, !!detail.moderation)) return unavailable('PROJECT_NOT_ACCEPTING')
  if (user && user.role !== 'user') return unavailable('USER_ROLE_REQUIRED')
  if (user?.id === detail.coordinator.id) return unavailable('OWNER_CANNOT_CONTRIBUTE')
  if (!user) return unavailable('LOGIN_REQUIRED')
  const ids = detail.needs.filter(isMoneyNeedOpen).map((need) => need.id)
  if (ids.length === 0) return unavailable('NO_OPEN_MONEY_NEED')
  const version = await latestPayoutVersion(exec, detail.id)
  const bank = version && findBank(version.bankCode)
  if (!version || !bank || !samePayout(currentPayout, version)) return unavailable('PAYOUT_NOT_VERIFIED', ids)

  const [projectCode] = await exec.select({ value: projectTransferCodes.codeNumber }).from(projectTransferCodes)
    .where(eq(projectTransferCodes.projectId, detail.id))
  const [userCode] = await exec.select({ value: userTransferCodes.codeNumber }).from(userTransferCodes)
    .where(eq(userTransferCodes.userId, user.id))
  if (!projectCode || !userCode) throw new Error('Transfer code missing for project or member')
  return {
    transferInstructions: {
      bankCode: version.bankCode, bankName: bank.name, accountName: version.accountName, accountNumber: version.accountNumber,
      eligibleNeedItemIds: ids, suggestedContent: `GN ${code('P', projectCode.value)} ${code('U', userCode.value)}`,
    },
    transferUnavailableReason: null,
    moneyContributionNeedIds: ids,
  }
}
