'use client'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/libs/utils/cn.ts'
import { EmptyState } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useSession } from '@/presentation/providers/SessionProvider.tsx'

export function AdminPageHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-[76ch] text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {action}
    </header>
  )
}

export function AdminToolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('min-w-0 rounded-xl border bg-card p-3 sm:p-4', className)}>{children}</div>
}

export function AdminLoading({ label }: { label: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="divide-y rounded-lg border bg-card motion-safe:animate-pulse">
        {['w-2/5', 'w-1/2', 'w-1/3'].map((width) => (
          <div key={width} className="flex min-h-11 items-center justify-between gap-4 px-3">
            <span className={cn('h-2.5 rounded-full bg-muted', width)} />
            <span className="h-2.5 w-1/5 rounded-full bg-muted" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Trang quản trị: chỉ admin. Máy chủ vẫn kiểm quyền; đây chỉ để không gọi API vô ích. */
export function AdminGate({ children }: { children: React.ReactNode }) {
  const { user, ready } = useSession()
  if (!ready) return <AdminLoading label="Đang kiểm tra phiên…" />
  if (user?.role !== 'admin')
    return (
      <EmptyState title="Không có quyền xem trang này">
        <p>Chỉ quản trị viên mở được trang này.</p>
      </EmptyState>
    )
  return children
}

export function Pager({ page, totalPages, busy, label, onPage }: { page: number; totalPages: number; busy: boolean; label: string; onPage: (page: number) => void }) {
  if (totalPages <= 1) return null
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="outline" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft aria-hidden="true" />
        Trang trước
      </Button>
      <p className="text-sm text-muted-foreground tabular-nums">
        Trang {page}/{totalPages}
      </p>
      <Button variant="outline" disabled={busy || page >= totalPages} onClick={() => onPage(page + 1)}>
        Trang sau
        <ChevronRight aria-hidden="true" />
      </Button>
    </nav>
  )
}
