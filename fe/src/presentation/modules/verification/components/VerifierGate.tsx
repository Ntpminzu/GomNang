'use client'

import Link from 'next/link'
import { EmptyState } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useSession } from '@/presentation/providers/SessionProvider.tsx'

export function VerifierGate({ children }: { children: React.ReactNode }) {
  const { user } = useSession()
  if (user?.role === 'verifier') return children

  return (
    <EmptyState title="Không có quyền xem trang này">
      <p>Khu vực này dành cho người xác minh.</p>
      <Button asChild><Link href={user ? '/' : '/login?next=/verify'}>{user ? 'Về trang dự án' : 'Đăng nhập'}</Link></Button>
    </EmptyState>
  )
}
