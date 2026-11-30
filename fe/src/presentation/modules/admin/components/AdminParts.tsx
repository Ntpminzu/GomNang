'use client'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { EmptyState, LoadingState } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useSession } from '@/presentation/providers/SessionProvider.tsx'

/** Trang quản trị: chỉ admin. Máy chủ vẫn kiểm quyền; đây chỉ để không gọi API vô ích. */
export function AdminGate({ children }: { children: React.ReactNode }) {
  const { user, ready } = useSession()
  if (!ready) return <LoadingState label="Đang kiểm tra phiên…" />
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
    <nav aria-label={label} className="flex items-center justify-between gap-3">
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
