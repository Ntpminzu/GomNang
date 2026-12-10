'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Activity, ClipboardList, Flag, FolderKanban, LayoutDashboard, Menu, ShieldCheck, Sun, Users } from 'lucide-react'
import { isMockMode } from '@/libs/config/env.ts'
import { cn } from '@/libs/utils/cn.ts'
import type { AdminDetail } from '@/libs/utils/redirect.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/presentation/components/ui/sheet.tsx'
import { AdminGate } from '@/presentation/modules/admin/components/AdminParts.tsx'
import { AccountMenu } from '@/presentation/modules/auth/components/AccountMenu.tsx'
import { UserSwitcher } from '@/presentation/modules/auth/index.ts'
import { SessionBoundary, useSession } from '@/presentation/providers/SessionProvider.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'
import styles from './admin-shell.module.css'

const overview = { href: '/admin', label: 'Tổng quan', Icon: LayoutDashboard }
const groups = [
  { label: 'Vận hành', items: [
    { href: '/admin/reports', label: 'Báo cáo dự án', Icon: Flag },
    { href: '/admin/projects', label: 'Quản lý dự án', Icon: FolderKanban },
  ] },
  { label: 'Tài khoản', items: [
    { href: '/admin/users', label: 'Quản lý tài khoản', Icon: Users },
    { href: '/admin/verifiers', label: 'Tài khoản kiểm duyệt', Icon: ShieldCheck },
  ] },
  { label: 'Giám sát', items: [
    { href: '/admin/ai-usage', label: 'Theo dõi AI', Icon: Activity },
    { href: '/admin/actions', label: 'Lịch sử quản trị', Icon: ClipboardList },
  ] },
]
const detailLabels = {
  project: { label: 'Chi tiết dự án', parent: '/admin/projects' },
  profile: { label: 'Hồ sơ tài khoản', parent: '/admin/users' },
  password: { label: 'Đổi mật khẩu', parent: '/admin/users' },
} satisfies Record<AdminDetail, { label: string; parent: string }>

function isCurrent(path: string, href: string) {
  return path === href || (href !== overview.href && path.startsWith(href + '/'))
}

function AdminNavigation({ path, parent, onNavigate }: { path: string; parent?: string; onNavigate?: () => void }) {
  const item = ({ href, label, Icon }: typeof overview) => (
    <Link
      key={href}
      href={href}
      onClick={onNavigate}
      aria-current={isCurrent(path, href) ? 'page' : parent === href ? 'location' : undefined}
      className={cn(
        'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary',
        (isCurrent(path, href) || parent === href) && 'bg-primary/10 font-semibold text-primary',
      )}
    >
      <Icon className="size-4.5 shrink-0" aria-hidden="true" />
      {label}
    </Link>
  )

  return (
    <nav aria-label="Điều hướng quản trị" className="space-y-5 px-3 py-4">
      {item(overview)}
      {groups.map(({ label, items }) => (
        <div key={label} className="space-y-0.5">
          <p className="mb-1 px-3 text-xs font-semibold text-muted-foreground">{label}</p>
          {items.map(item)}
        </div>
      ))}
    </nav>
  )
}

export function AdminShell({ children, detail }: { children: React.ReactNode; detail?: AdminDetail }) {
  const path = usePathname()
  const { user } = useSession()
  const isAdmin = user?.role === 'admin'
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => setMenuOpen(false), [path, isAdmin])
  const context = detail ? detailLabels[detail] : undefined
  const section = [overview, ...groups.flatMap((group) => group.items)].find((entry) => isCurrent(path, entry.href))

  return (
    <div className={`${styles.shell} min-h-dvh`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">
        Bỏ qua điều hướng
      </a>
      <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b bg-card px-2 sm:gap-3 sm:px-4 lg:px-5">
        {isAdmin && (
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon-lg" aria-label="Mở điều hướng quản trị" className="shrink-0 lg:hidden">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto">
              <SheetHeader><SheetTitle>Điều hướng quản trị</SheetTitle><SheetDescription className="sr-only">Chọn mục quản lý Gom Nắng.</SheetDescription></SheetHeader>
              <AdminNavigation path={path} parent={context?.parent} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
        )}
        <Link href={isAdmin ? '/admin' : '/'} className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary lg:w-[calc(15rem-2.5rem)]">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sun text-foreground dark:text-black" aria-hidden="true">
            <Sun className="size-4.5" />
          </span>
          <span className="text-sm whitespace-nowrap sm:text-base">Gom Nắng</span>
        </Link>
        {isAdmin && <div className="hidden min-w-0 items-center gap-2 border-l pl-4 text-sm lg:flex">
          <span className="text-muted-foreground">Quản trị</span>
          <span aria-hidden="true" className="text-muted-foreground">/</span>
          <span className="truncate font-medium">{context?.label ?? section?.label ?? 'Khu quản trị'}</span>
        </div>}
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <ThemeToggle />
          {isMockMode ? <UserSwitcher /> : <AccountMenu />}
        </div>
      </header>

      <div className={cn('mx-auto min-w-0', isAdmin && 'lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]')}>
        {isAdmin && <aside className="hidden border-r bg-card lg:block">
          <div className="sticky top-16 max-h-[calc(100dvh-4rem)] overflow-y-auto">
            <AdminNavigation path={path} parent={context?.parent} />
          </div>
        </aside>}
        <main id="main" tabIndex={-1} className={cn('mx-auto w-full max-w-[100rem] min-w-0 px-4 pt-5 pb-12 sm:px-6 sm:pt-7 lg:px-8', isAdmin && 'min-h-[calc(100dvh-4rem)]')}>
          <SessionBoundary><AdminGate>{children}</AdminGate></SessionBoundary>
        </main>
      </div>
    </div>
  )
}
