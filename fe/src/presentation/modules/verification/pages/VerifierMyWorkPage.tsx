'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { Bookmark } from 'lucide-react'
import { getVerificationQueue, withDemoMode } from '@/libs/api/index.ts'
import { ApiErrorState, DemoSwitch, EmptyState, LoadingState, PageHeader, SectionHeading } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { ChangeRequestQueue } from '../components/ChangeRequestQueue.tsx'
import { VerificationRows } from '../components/VerificationRows.tsx'
import { useSavedWork } from '../hooks/use-saved-work.ts'

export default function VerifierMyWorkPage() {
  const { mode, user, state, reload } = useLoad(getVerificationQueue)
  const work = useSavedWork(user?.id ?? '', mode, 'project')

  useEffect(() => {
    if (state.status === 'ok') {
      const available = new Set(state.data.map((project) => project.id))
      work.removeUnavailable(work.ids.filter((id) => !available.has(id)))
    }
  }, [state])

  const projects = state.status === 'ok' ? state.data.filter((project) => work.ids.includes(project.id)) : []

  return (
    <>
      <PageHeader title="Việc của tôi" description="Tiếp tục các hồ sơ và đề nghị bạn đã lưu trên trình duyệt này." />
      <DemoSwitch mode={mode} basePath="/verify/my-work" />
      <div className="space-y-8">
        <section aria-labelledby="saved-projects">
          <SectionHeading id="saved-projects" action={<Button asChild variant="ghost"><Link href={withDemoMode('/verify', mode)}>Mở hàng chờ</Link></Button>}>Hồ sơ dự án</SectionHeading>
          {state.status === 'loading' && <LoadingState label="Đang tải hồ sơ đã lưu…" />}
          {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
          {state.status === 'ok' && (projects.length ? <VerificationRows projects={projects} mode={mode} savedIds={work.ids} onSave={work.setSaved} myWork /> : (
            <EmptyState title="Chưa có hồ sơ đã lưu" icon={<Bookmark aria-hidden="true" />}>
              <p>Chọn “Lưu để xem tiếp” bên cạnh hồ sơ trong hàng chờ.</p>
            </EmptyState>
          ))}
        </section>
        <section aria-labelledby="saved-changes">
          <SectionHeading id="saved-changes" action={<Button asChild variant="ghost"><Link href={withDemoMode('/verify/change-requests', mode)}>Mở hàng chờ đề nghị</Link></Button>}>Đề nghị sửa</SectionHeading>
          <ChangeRequestQueue savedOnly />
        </section>
      </div>
    </>
  )
}
