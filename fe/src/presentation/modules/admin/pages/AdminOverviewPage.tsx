'use client'

import Link from 'next/link'
import { ArrowRight, EyeOff, Flag, History, LockKeyhole, RotateCw } from 'lucide-react'
import type { AdminAction, AdminActionEntry, AdminPage, AdminProjectItem, AdminUserSummary } from '@gomnang/domain/admin.ts'
import { REPORT_CATEGORIES, type ProjectReport } from '@gomnang/domain/project-reports.ts'
import { request } from '@/libs/api/client.ts'
import { cn } from '@/libs/utils/cn.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ApiErrorState } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { useLoad, type Load } from '@/presentation/hooks/use-load.ts'
import { AdminLoading, AdminPageHeader } from '../components/AdminParts.tsx'

const pendingReports = '/admin/reports?status=pending'
const actions = '/admin/actions'

const actionLabels = {
  project_hidden: 'Ẩn dự án',
  project_restored: 'Khôi phục dự án',
  verifier_created: 'Cấp tài khoản kiểm duyệt',
  user_locked: 'Khóa tài khoản',
  user_unlocked: 'Mở khóa tài khoản',
} satisfies Record<AdminAction, string>

function SummaryCard({ title, Icon, iconClass, href, linkLabel, state, retry }: {
  title: string
  Icon: typeof Flag
  iconClass: string
  href: string
  linkLabel: string
  state: Load<{ total: number }>
  retry: () => void
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', iconClass)} aria-hidden="true"><Icon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
          {state.status === 'ok' && <p className="mt-1 text-3xl leading-tight font-semibold tracking-tight tabular-nums">{state.data.total.toLocaleString('vi-VN')}</p>}
          {state.status === 'loading' && <p role="status" className="mt-2 text-sm text-muted-foreground">Đang tải…</p>}
          {state.status === 'error' && <p role="status" className="mt-2 text-sm text-destructive">Không tải được số liệu</p>}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
        <Button asChild variant="ghost" size="sm" className="min-h-9 px-2 text-primary">
          <Link href={href}>{linkLabel}<ArrowRight aria-hidden="true" className="size-4" /></Link>
        </Button>
        {state.status === 'error' && <Button variant="outline" size="sm" onClick={retry} aria-label={`Thử lại: ${title}`}><RotateCw aria-hidden="true" />Thử lại</Button>}
      </div>
    </section>
  )
}

export default function AdminOverviewPage() {
  const reports = useLoad(() => request<AdminPage<ProjectReport>>('/api/admin/reports?status=pending&page=1&pageSize=5'))
  const hidden = useLoad(() => request<AdminPage<AdminProjectItem>>('/api/admin/projects?hidden=true&page=1&pageSize=1'))
  const locked = useLoad(() => request<AdminPage<AdminUserSummary>>('/api/admin/users?status=locked&page=1&pageSize=1'))
  const activity = useLoad(() => request<AdminPage<AdminActionEntry>>('/api/admin/actions?page=1&pageSize=5'))

  return (
    <div className="space-y-5 sm:space-y-6">
      <AdminPageHeader title="Tổng quan" description="Theo dõi các báo cáo cần xử lý và hoạt động quản trị gần đây." />

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard title="Báo cáo chờ xử lý" Icon={Flag} iconClass="bg-warning/10 text-warning" href={pendingReports} linkLabel="Xem báo cáo chờ" state={reports.state} retry={reports.reload} />
        <SummaryCard title="Dự án bị ẩn" Icon={EyeOff} iconClass="bg-primary/10 text-primary" href="/admin/projects?hidden=true" linkLabel="Xem dự án bị ẩn" state={hidden.state} retry={hidden.reload} />
        <SummaryCard title="Tài khoản bị khóa" Icon={LockKeyhole} iconClass="bg-destructive/10 text-destructive" href="/admin/users?status=locked" linkLabel="Xem tài khoản bị khóa" state={locked.state} retry={locked.reload} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section aria-labelledby="overview-reports" className="min-w-0 rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
            <h2 id="overview-reports" className="font-semibold">Báo cáo cần xử lý</h2>
            <Button asChild variant="ghost" size="sm" className="min-h-9 text-primary"><Link href={pendingReports}>Mở hàng chờ <ArrowRight aria-hidden="true" /></Link></Button>
          </div>
          {reports.state.status === 'loading' && <div className="p-4"><AdminLoading label="Đang tải hàng chờ báo cáo…" /></div>}
          {reports.state.status === 'error' && <div className="p-4"><ApiErrorState error={reports.state.error} onRetry={reports.reload} /></div>}
          {reports.state.status === 'ok' && (reports.state.data.items.length ? (
            <Table aria-labelledby="overview-reports" className="table-fixed">
              <TableHeader className="bg-muted/55">
                <TableRow>
                  <TableHead scope="col" className="w-[43%] pl-4 whitespace-normal sm:pl-5">Dự án</TableHead>
                  <TableHead scope="col" className="w-[30%] whitespace-normal">Loại báo cáo</TableHead>
                  <TableHead scope="col" className="w-[27%] pr-4 whitespace-normal sm:pr-5">Thời điểm</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>{reports.state.data.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="py-3 pl-4 font-medium whitespace-normal [overflow-wrap:anywhere] sm:pl-5">{item.projectName}</TableCell>
                  <TableCell className="py-3 whitespace-normal text-muted-foreground">{REPORT_CATEGORIES[item.category]}</TableCell>
                  <TableCell className="py-3 pr-4 whitespace-normal text-muted-foreground tabular-nums sm:pr-5"><time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          ) : (
            <div className="flex items-center gap-3 px-4 py-5 text-sm text-muted-foreground sm:px-5">
              <Flag aria-hidden="true" className="size-5 shrink-0 text-primary" /> Chưa có báo cáo chờ xử lý.
            </div>
          ))}
        </section>

        <section aria-labelledby="overview-activity" className="min-w-0 rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
            <h2 id="overview-activity" className="font-semibold">Hoạt động gần đây</h2>
            <Button asChild variant="ghost" size="sm" className="min-h-9 text-primary"><Link href={actions}>Xem lịch sử <ArrowRight aria-hidden="true" /></Link></Button>
          </div>
          {activity.state.status === 'loading' && <div className="p-4"><AdminLoading label="Đang tải hoạt động quản trị…" /></div>}
          {activity.state.status === 'error' && <div className="p-4"><ApiErrorState error={activity.state.error} onRetry={activity.reload} /></div>}
          {activity.state.status === 'ok' && (activity.state.data.items.length ? (
            <ul className="divide-y">
              {activity.state.data.items.map((item) => (
                <li key={item.id} className="px-4 py-3.5 text-sm [overflow-wrap:anywhere] sm:px-5">
                  <p className="font-semibold">{actionLabels[item.action]} <span className="font-normal text-muted-foreground">· {item.target.name}</span></p>
                  <p className="mt-1 text-xs text-muted-foreground">{item.actor.name} · <time dateTime={item.at}>{formatTime(item.at)}</time></p>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-3 px-4 py-5 text-sm text-muted-foreground sm:px-5">
              <History aria-hidden="true" className="size-5 shrink-0 text-primary" /> Chưa có hoạt động quản trị.
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
