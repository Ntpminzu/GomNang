import type { NeedKind } from '@gomnang/domain/types.ts'
import { cn } from '@/libs/utils/cn.ts'

// Cùng nét vẽ, mỗi loại có một hình riêng: thùng quà, tiền góp, tình nguyện, kỹ năng, vận chuyển.
const MOTIF: Record<NeedKind, string> = {
  goods: 'M113 47h94v48h-94z M106 33h108v14H106z M160 33v62 M160 33c-38 0-38-38-8-20l8 20c38 0 38-38 8-20z',
  money: 'M107 34h106v57H107z M117 48a6 6 0 0 0 6-6h74a6 6 0 0 0 6 6v29a6 6 0 0 0-6 6h-74a6 6 0 0 0-6-6z M160 52a10 10 0 1 0 0 20 10 10 0 1 0 0-20',
  labor: 'M160 24a10 10 0 1 0 .01 0z M137 80V58l23 12 23-12v22 M126 42a7 7 0 1 0 .01 0z M194 42a7 7 0 1 0 .01 0z M111 85V71a15 15 0 0 1 26-10 M209 85V71a15 15 0 0 0-26-10 M146 95h28',
  skill: 'M160 49c-12-13-31-15-53-10v44c22-5 41-3 53 10 12-13 31-15 53-10V39c-22-5-41-3-53 10v44 M123 54l20 4 M123 67l20 4 M177 58l20-4 M177 71l20-4 M160 15v11 M145 21l5 8 M175 21l-5 8',
  venue: 'M105 78V39h68v39z M173 49h21l19 18v11h-40 M194 49v19h19 M128 79a10 10 0 1 0 .01 0z M192 79a10 10 0 1 0 .01 0z M115 100h90',
}

/** Màu chủ đạo theo loại nhu cầu chính — cùng một bộ token với cả app, tự đổi theo nền sáng/tối. */
const TINT: Record<NeedKind, { sky: string; hill: string }> = {
  goods: { sky: 'var(--primary)', hill: 'var(--primary)' },
  money: { sky: 'var(--success)', hill: 'var(--success)' },
  labor: { sky: 'var(--cta)', hill: 'var(--cta)' },
  skill: { sky: 'var(--primary)', hill: 'var(--cta)' },
  venue: { sky: 'var(--warning)', hill: 'var(--primary)' },
}

/** Số giả ngẫu nhiên cố định theo id: cùng dự án luôn ra cùng ảnh bìa, dự án khác nhau thì khác nhau. */
function seed(id: string) {
  let h = 2166136261
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return (h >>> 0) / 4294967296
}

/**
 * Ảnh bìa minh hoạ cho dự án: mặt trời (chữ "nắng" của GOM NẮNG) trên dải đồi, tô theo loại nhu cầu chính.
 * Vẽ bằng SVG nên không tải ảnh, nhẹ và đồng bộ ở mọi màn (thẻ dự án, trang chi tiết).
 */
export function ProjectCover({
  id,
  kind,
  muted,
  className,
  children,
}: {
  id: string
  kind: NeedKind
  muted?: boolean
  className?: string
  children?: React.ReactNode
}) {
  const r = seed(id)
  const sunX = 70 + Math.round(r * 180)
  const crest = 52 + Math.round(((r * 7) % 1) * 18)
  const { sky, hill } = TINT[kind]

  return (
    <div className={cn('relative overflow-hidden', muted && 'grayscale', className)}>
      <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox="0 0 320 120" preserveAspectRatio="xMidYMid slice">
        <rect width="320" height="120" fill={sky} fillOpacity="0.10" />
        <g fill="var(--sun)">
          <circle cx={sunX} cy="40" r="34" fillOpacity="0.14" />
          <circle cx={sunX} cy="40" r="18" fillOpacity="0.55" />
        </g>
        <path d={`M0 ${crest + 14} C 80 ${crest - 8}, 160 ${crest + 28}, 320 ${crest} V120 H0 Z`} fill={hill} fillOpacity="0.16" />
        <path d={`M0 ${crest + 34} C 110 ${crest + 16}, 210 ${crest + 46}, 320 ${crest + 26} V120 H0 Z`} fill={hill} fillOpacity="0.24" />
      </svg>
      <svg aria-hidden="true" viewBox="100 6 120 100" className="absolute top-1/2 right-[8%] h-4/5 w-[40%] -translate-y-1/2 text-foreground/50">
        <path d={MOTIF[kind]} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <div className="relative h-full">{children}</div>
    </div>
  )
}
