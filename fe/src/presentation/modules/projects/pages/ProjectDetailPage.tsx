'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { CalendarDays, MapPin, Users } from 'lucide-react'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import type { VerificationProjectDetail } from '@gomnang/domain/verification.ts'
import { getProject, getVerificationProject, withDemoMode } from '@/libs/api/index.ts'
import { formatDate } from '@/libs/utils/project.ts'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { ApiErrorState, BackLink, DemoSwitch, EmptyState, LoadingState } from '@/presentation/components/index.ts'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/presentation/components/ui/tabs.tsx'
import { ContributionsTable } from '@/presentation/modules/contributions/index.ts'
import { MoneyHistory } from '@/presentation/modules/contributions/components/MoneyHistory.tsx'
import { ReconcileQueue } from '@/presentation/modules/contributions/components/ReconcileQueue.tsx'
import { Ledger, UpdatesFeed } from '@/presentation/modules/transparency/index.ts'
import { AssessmentPanel, PayoutInfo, ReviewPanel, SubmissionHistory } from '@/presentation/modules/verification/index.ts'
import { VerifierProjectView } from '@/presentation/modules/verification/components/VerifierProjectView.tsx'
import type { PanelProps } from '@/presentation/types/project-panels.ts'
import { AuditTable } from '../components/AuditTable.tsx'
import { DraftPanel } from '../components/DraftPanel.tsx'
import { ChangeRequestPanel } from '../components/ChangeRequestPanel.tsx'
import { LifecyclePanel, ProjectOutcome } from '../components/LifecyclePanel.tsx'
import { LifecycleStepper } from '../components/LifecycleStepper.tsx'
import { NeedsList } from '../components/NeedsList.tsx'
import { ProjectCover } from '../components/ProjectCover.tsx'
import { ProjectNotices } from '../components/ProjectNotices.tsx'
import { ReportProjectDialog } from '../components/ReportProjectDialog.tsx'
import { ProjectSidebar } from '../components/ProjectSidebar.tsx'
import { StatusBadge } from '../components/status.tsx'

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>()
  // Verifier mở từ hàng chờ: lấy bản kiểm hồ sơ có tài khoản nhận tiền và các lần nộp (SCRUM-34/35).
  const query = useSearchParams()
  const view = query.get('view') === 'verification' ? 'verification' : 'project'
  const { mode, user, state, reload } = useLoad<ProjectDetail | VerificationProjectDetail>(
    (m) => view === 'verification' ? getVerificationProject(id, m) : getProject(id, m),
    [id, view],
  )
  // Link xác minh của hồ sơ đã được xử lý (409 PROJECT_NOT_PENDING): mở bản thường thay vì báo lỗi.
  useEffect(() => {
    if (user?.role === 'verifier' || view !== 'verification' || state.status !== 'error' || state.error.code !== 'PROJECT_NOT_PENDING') return
    const url = new URL(window.location.href)
    url.searchParams.delete('view')
    window.history.replaceState(null, '', url)
  }, [user?.role, view, state])

  if (user?.role === 'verifier') {
    const fromMyWork = query.get('from') === 'my-work'
    const back = withDemoMode(fromMyWork ? '/verify/my-work' : '/verify', mode)
    const url = `/projects/${id}${view === 'verification' ? `?view=verification${fromMyWork ? '&from=my-work' : ''}` : ''}`
    const unavailable = state.status === 'error' && (state.error.code === 'PROJECT_NOT_PENDING' || state.error.status === 404)
    return (
      <>
        <BackLink href={back}>{fromMyWork ? 'Về Việc của tôi' : 'Về hàng chờ xác minh'}</BackLink>
        <DemoSwitch mode={mode} basePath={url} />
        {state.status === 'loading' && <LoadingState label="Đang tải hồ sơ xác minh…" />}
        {unavailable && <EmptyState title="Hồ sơ không còn trong hàng chờ"><p>Quay về danh sách để tiếp tục xử lý các hồ sơ đang chờ.</p></EmptyState>}
        {state.status === 'error' && !unavailable && <ApiErrorState error={state.error} onRetry={reload} />}
        {state.status === 'ok' && (
          <VerifierProjectView
            project={state.data}
            user={user}
            mode={mode}
            onChanged={reload}
            submissions={'submissionHistory' in state.data ? state.data.submissionHistory : undefined}
            payoutBankName={'payoutBankName' in state.data ? state.data.payoutBankName : null}
            verificationReturnHref={back}
          />
        )}
      </>
    )
  }

  return (
    <>
      {user?.role === 'admin'
        ? <BackLink href="/admin/projects">Về quản lý dự án</BackLink>
        : <BackLink href={withDemoMode('/', mode)}>Về danh sách dự án</BackLink>}
      <DemoSwitch mode={mode} basePath={`/projects/${id}`} />
      {state.status === 'loading' && <LoadingState label="Đang tải thông tin dự án…" />}
      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'ok' && (
        <ProjectView
          project={state.data}
          user={user}
          mode={mode}
          onChanged={reload}
          submissions={'submissionHistory' in state.data ? state.data.submissionHistory : undefined}
          payoutBankName={'payoutBankName' in state.data ? state.data.payoutBankName : undefined}
        />
      )}
    </>
  )
}

type Tab = 'needs' | 'updates' | 'contributions' | 'reconcile' | 'ledger' | 'history'
const TABS: readonly Tab[] = ['needs', 'updates', 'contributions', 'reconcile', 'ledger', 'history']
/** ?tab=… cho phép link thẳng tới một tab, ví dụ từ trang Việc của tôi. */
const tabFromUrl = (): Tab => {
  const t = new URLSearchParams(window.location.search).get('tab') as Tab
  return TABS.includes(t) ? t : 'needs'
}

function ProjectView({ payoutBankName, ...props }: PanelProps & { payoutBankName?: string | null }) {
  const { project, submissions } = props
  // Tab và khối riêng theo quyền máy chủ trả về (SCRUM-20/21); link ?tab=… tới tab không được mở thì rơi về Nhu cầu.
  const shown = {
    ...project.permissions.tabs,
    reconcile: props.user?.role === 'user'
      && props.user.id === project.coordinator.id && project.permissions.tabs.ledger,
  }
  const [tab, setTab] = useState<Tab>(tabFromUrl)
  const tabsRef = useRef<HTMLDivElement>(null)
  const showAssessment = project.permissions.view.assessment && project.latestAssessment

  // Vào bằng link ?tab=…: cuộn tới khu tab và đưa tab đang chọn vào tầm nhìn (thanh tab cuộn ngang trên điện thoại).
  useEffect(() => {
    if (tabFromUrl() === 'needs') return
    tabsRef.current?.scrollIntoView({ block: 'start' })
    tabsRef.current?.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [])

  const openTab = (next: Tab) => {
    setTab(next)
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        <header className="space-y-4">
          <ProjectCover
            id={project.id}
            kind={project.needs.at(0)?.kind ?? 'goods'}
            muted={project.status === 'cancelled'}
            className="h-32 rounded-2xl border sm:h-40"
          >
            <div className="flex h-full items-start p-4">
              <StatusBadge status={project.status} className="bg-card/90 backdrop-blur" />
            </div>
          </ProjectCover>
          <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-3xl">{project.name}</h1>
          <p className="text-lg text-pretty text-muted-foreground">{project.goal}</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <Users className="size-4" aria-hidden="true" />
              {project.beneficiaryGroup}
            </li>
            <li className="flex min-w-0 items-start gap-1.5">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 wrap-anywhere">{project.location}</span>
            </li>
            <li className="flex items-center gap-1.5">
              <CalendarDays className="size-4" aria-hidden="true" />
              {formatDate(project.startDate)}
              {project.endDate !== project.startDate && ` → ${formatDate(project.endDate)}`}
            </li>
          </ul>
          <div className="rounded-xl border bg-card p-4">
            <LifecycleStepper status={project.status} auditLog={project.auditLog} />
          </div>
        </header>

        <ProjectNotices project={project} user={props.user} />
        {project.payoutChangedAt && (
          <p className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
            Tài khoản nhận tiền đã đổi ngày {new Date(project.payoutChangedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.
          </p>
        )}
        <ProjectOutcome project={project} />
        <DraftPanel {...props} />
        {submissions && (
          <div className="space-y-4 rounded-2xl border bg-card p-5">
            <h2 className="text-lg font-semibold">Hồ sơ xác minh</h2>
            {project.needs.some((n) => n.kind === 'money') && <PayoutInfo payout={project.payout} bankName={payoutBankName ?? null} />}
            <SubmissionHistory history={submissions} />
            {submissions.items.length === 0 && <p className="text-sm text-muted-foreground">Hồ sơ cũ chưa có lịch sử các lần nộp.</p>}
          </div>
        )}
        {/* Người xác minh quyết định trước; người gác cổng chỉ là công cụ hỗ trợ đặt bên dưới. */}
        <ReviewPanel key={project.id + ":" + submissions?.activeSubmissionNo} {...props} />
        {showAssessment && <AssessmentPanel {...props} />}
        <LifecyclePanel {...props} onShowTab={openTab} />
        <ChangeRequestPanel {...props} />

        <div ref={tabsRef} className="scroll-mt-24">
          <Tabs value={shown[tab] ? tab : 'needs'} onValueChange={(v) => setTab(v as Tab)}>
            {/* Năm tab không vừa màn 375px: cho cuộn ngang trong thanh tab, trang thì không cuộn ngang. */}
            <div className="-mx-4 mb-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <TabsList className="w-max">
                {shown.needs && <TabsTrigger value="needs">Nhu cầu ({project.needs.length})</TabsTrigger>}
                {shown.updates && <TabsTrigger value="updates">Bảng tin ({project.updates.length})</TabsTrigger>}
                {shown.contributions && <TabsTrigger value="contributions">Đóng góp ({project.contributions.length})</TabsTrigger>}
                {shown.reconcile && <TabsTrigger value="reconcile">Đối soát</TabsTrigger>}
                {shown.ledger && <TabsTrigger value="ledger">Thu chi</TabsTrigger>}
                {shown.history && <TabsTrigger value="history">Sổ ghi vết</TabsTrigger>}
              </TabsList>
            </div>
            {shown.needs && (
              <TabsContent value="needs">
                <NeedsList {...props} />
              </TabsContent>
            )}
            {/* Giữ ô đăng tin trong DOM khi đổi tab để bản nháp chưa gửi không mất. */}
            {shown.updates && (
              <TabsContent value="updates" forceMount className="data-[state=inactive]:hidden">
                <UpdatesFeed {...props} />
              </TabsContent>
            )}
            {shown.contributions && (
              <TabsContent value="contributions">
                <ContributionsTable {...props} />
              </TabsContent>
            )}
            {shown.reconcile && (
              <TabsContent value="reconcile">
                <ReconcileQueue {...props} />
              </TabsContent>
            )}
            {shown.ledger && (
              <TabsContent value="ledger" className="space-y-8">
                <Ledger {...props} />
                <MoneyHistory key={project.id} project={project} mode={props.mode} />
              </TabsContent>
            )}
            {shown.history && (
              <TabsContent value="history" className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Mọi thay đổi trạng thái đều được ghi lại và không sửa được. Đây là cách hệ thống chứng minh tính minh bạch.
                </p>
                <AuditTable entries={project.auditLog} />
              </TabsContent>
            )}
          </Tabs>
        </div>
      </div>

      <div className="min-w-0 space-y-4">
        <ProjectSidebar guest={!props.user} project={project} onJoin={() => openTab('needs')} />
        {props.user?.role === 'user' && props.user.id !== project.coordinator.id && project.permissions.tabs.updates && !project.moderation && (
          <ReportProjectDialog id={project.id} />
        )}
      </div>
    </div>
  )
}
