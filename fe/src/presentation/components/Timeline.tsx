import type { LucideIcon } from 'lucide-react'
import { formatTime } from '@/libs/utils/date.ts'
import { cn } from '@/libs/utils/cn.ts'
import { toneClass, type Tone } from './ui.tsx'

/** Dòng thời gian dọc (design system 3.8, ref 13): mỗi mốc có icon theo tone, thời điểm, tiêu đề và mô tả. */
export type TimelineItem = { id: string; at: string | null; title: React.ReactNode; description?: React.ReactNode; tone: Tone; icon: LucideIcon }

export function Timeline({ items, label }: { items: TimelineItem[]; label: string }) {
  return (
    <ol aria-label={label} className="space-y-0">
      {items.map(({ id, at, title, description, tone, icon: Icon }, i) => (
        <li key={id} className="relative flex gap-3 pb-5 last:pb-0">
          {i < items.length - 1 && <span aria-hidden="true" className="absolute top-9 bottom-0 left-[17px] w-px bg-border" />}
          <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-full', toneClass[tone])}>
            <Icon className="size-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-1 pt-1.5">
            <p className="text-sm font-medium">{title}</p>
            {at && (
              <p className="text-xs text-muted-foreground">
                <time dateTime={at}>{formatTime(at)}</time>
              </p>
            )}
            {description && <div className="text-sm break-words text-muted-foreground">{description}</div>}
          </div>
        </li>
      ))}
    </ol>
  )
}
