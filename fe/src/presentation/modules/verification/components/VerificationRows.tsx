'use client'

import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { QueueItem } from '@gomnang/domain/types.ts'
import { withDemoMode, type DemoMode } from '@/libs/api/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { SaveWorkButton } from './SaveWorkButton.tsx'
import { VerdictBadge } from './status.tsx'

export function VerificationRows({ projects, mode, savedIds, onSave, myWork = false }: {
  projects: QueueItem[]
  mode: DemoMode
  savedIds: string[]
  onSave: (id: string, saved: boolean) => void
  myWork?: boolean
}) {
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {projects.map((project) => {
        const href = withDemoMode(`/projects/${project.id}?view=verification${myWork ? '&from=my-work' : ''}`, mode)
        const assessment = project.latestAssessment
        return (
          <li key={project.id} className="grid gap-3 p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(10rem,auto)_auto] xl:items-center xl:gap-6">
            <div className="min-w-0 space-y-1">
              <Link href={href} className="inline-block rounded-sm font-semibold wrap-anywhere hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">{project.name}</Link>
              <p className="text-sm wrap-anywhere text-muted-foreground">{project.coordinator.name} · {project.location}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {assessment ? <><span>Gợi ý tự động</span><VerdictBadge verdict={assessment.verdict} /></> : 'Chưa có kết quả rà soát'}
            </div>
            <div className="flex flex-wrap items-center gap-1 xl:justify-end">
              <SaveWorkButton name={project.name} saved={savedIds.includes(project.id)} onChange={(saved) => onSave(project.id, saved)} />
              <Button asChild variant="outline" className="min-h-10">
                <Link href={href}>{myWork ? 'Mở lại' : 'Mở hồ sơ'} <ArrowRight aria-hidden="true" /></Link>
              </Button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
