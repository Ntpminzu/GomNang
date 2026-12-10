'use client'

import { useState } from 'react'
import { ClipboardCheck, Search } from 'lucide-react'
import { fold } from '@gomnang/domain/catalog.ts'
import { getVerificationQueue } from '@/libs/api/index.ts'
import { ApiErrorState, DemoSwitch, EmptyState, LoadingState, PageHeader } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { VerificationRows } from '../components/VerificationRows.tsx'
import { useSavedWork } from '../hooks/use-saved-work.ts'

export default function VerificationQueuePage() {
  const { mode, user, state, reload } = useLoad(getVerificationQueue)
  const work = useSavedWork(user?.id ?? '', mode, 'project')
  const [query, setQuery] = useState('')
  const [warningsOnly, setWarningsOnly] = useState(false)
  const projects = state.status === 'ok' ? state.data : []
  const search = fold(query.trim())
  const hasWarning = (project: (typeof projects)[number]) => project.latestAssessment !== null && project.latestAssessment.verdict !== 'PASS'
  const visible = projects.filter((project) => {
    return fold(project.name).includes(search) && (!warningsOnly || hasWarning(project))
  })

  return (
    <>
      <PageHeader title="Hàng chờ xác minh" description="Mở hồ sơ để kiểm tra và quyết định. Hồ sơ chờ lâu được ưu tiên lên trước." />
      <DemoSwitch mode={mode} basePath="/verify" />
      {state.status === 'loading' && <LoadingState label="Đang tải hàng chờ xác minh…" />}
      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'ok' && (projects.length === 0 ? (
        <EmptyState title="Không còn dự án nào chờ xác minh" icon={<ClipboardCheck aria-hidden="true" />}>
          <p>Dự án mới gửi lên sẽ xuất hiện ở đây.</p>
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 sm:p-4">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" aria-label="Tìm theo tên dự án" placeholder="Tìm theo tên dự án" value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-10 pl-9" />
            </div>
            <Button type="button" variant={warningsOnly ? 'secondary' : 'outline'} className="min-h-10 aria-pressed:border-primary/50" aria-pressed={warningsOnly} onClick={() => setWarningsOnly(!warningsOnly)}>
              Có cảnh báo ({projects.filter(hasWarning).length})
            </Button>
            <p role="status" className="text-sm text-muted-foreground sm:ml-auto">
              {visible.length === projects.length ? `${projects.length} hồ sơ chờ` : `${visible.length}/${projects.length} hồ sơ`}
            </p>
          </div>
          {visible.length ? <VerificationRows projects={visible} mode={mode} savedIds={work.ids} onSave={work.setSaved} /> : (
            <EmptyState title="Không tìm thấy hồ sơ phù hợp">
              <Button variant="outline" onClick={() => { setQuery(''); setWarningsOnly(false) }}>Xóa bộ lọc</Button>
            </EmptyState>
          )}
        </div>
      ))}
    </>
  )
}
