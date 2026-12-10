import { NEED_KIND_LABEL } from '@gomnang/domain/types.ts'
import { formatDate } from '@/libs/utils/project.ts'
import { Panel } from '@/presentation/components/index.ts'
import { StatusBadge } from '@/presentation/modules/projects/components/status.tsx'
import type { PanelProps } from '@/presentation/types/project-panels.ts'
import { AssessmentPanel } from './AssessmentPanel.tsx'
import { PayoutInfo } from './PayoutInfo.tsx'
import { ReviewPanel } from './ReviewPanel.tsx'
import { SubmissionHistory } from './SubmissionHistory.tsx'

export function VerifierProjectView({ payoutBankName, ...props }: PanelProps & { payoutBankName: string | null }) {
  const { project, submissions } = props
  const details = [
    { label: 'Người điều phối', value: project.coordinator.name },
    { label: 'Nhóm thụ hưởng', value: project.beneficiaryGroup },
    { label: 'Địa điểm', value: project.location },
    { label: 'Thời gian', value: project.startDate === project.endDate ? formatDate(project.startDate) : `${formatDate(project.startDate)} – ${formatDate(project.endDate)}` },
  ]

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <StatusBadge status={project.status} />
        <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere sm:text-3xl">{project.name}</h1>
      </header>
      <div className={project.status === 'pending_verification' ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.75fr)]' : 'max-w-4xl space-y-5'}>
        <div className="min-w-0 space-y-5">
          <Panel title="Thông tin dự án" titleId="verify-project-info">
            <p className="text-sm leading-relaxed whitespace-pre-line wrap-anywhere">{project.goal}</p>
            <dl className="mt-4 grid grid-cols-1 gap-4 border-t pt-4 text-sm sm:grid-cols-2">
              {details.map(({ label, value }) => <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-medium wrap-anywhere">{value}</dd></div>)}
            </dl>
          </Panel>
          {project.permissions.tabs.needs && (
            <Panel title={`Nhu cầu (${project.needs.length})`} titleId="verify-project-needs">
              {project.needs.length ? (
                <ul className="divide-y">
                  {project.needs.map((need) => (
                    <li key={need.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-medium wrap-anywhere">{need.label}</p>
                        <p className="text-sm text-muted-foreground">{NEED_KIND_LABEL[need.kind]}</p>
                        {need.shift && <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{formatDate(need.shift.date)} · {need.shift.start}–{need.shift.end} · {need.shift.place}</p>}
                      </div>
                      <p className="text-sm font-medium wrap-anywhere tabular-nums">{need.targetQty.toLocaleString('vi-VN')} {need.unit}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Hồ sơ chưa có hạng mục nhu cầu.</p>}
            </Panel>
          )}
          {submissions && (
            <>
              {project.needs.some((need) => need.kind === 'money') && (
                <PayoutInfo payout={project.payout} bankName={payoutBankName} heading="h2" />
              )}
              <Panel title="Lịch sử hồ sơ" titleId="verify-project-history">
                <SubmissionHistory history={submissions} />
                {submissions.items.length === 0 && <p className="text-sm text-muted-foreground">Hồ sơ cũ chưa có lịch sử các lần nộp.</p>}
              </Panel>
            </>
          )}
          {project.permissions.view.assessment && <AssessmentPanel {...props} />}
        </div>
        {project.status === 'pending_verification' && (
          <div className="min-w-0"><ReviewPanel key={`${project.id}:${submissions?.activeSubmissionNo}`} {...props} /></div>
        )}
      </div>
    </div>
  )
}
