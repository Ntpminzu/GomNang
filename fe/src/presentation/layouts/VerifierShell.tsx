'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bookmark, ClipboardCheck, FilePenLine, Menu, Sun } from 'lucide-react'
import { isMockMode } from '@/libs/config/env.ts'
import { cn } from '@/libs/utils/cn.ts'
import type { AdminDetail } from '@/libs/utils/redirect.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/presentation/components/ui/sheet.tsx'
import { AccountMenu } from '@/presentation/modules/auth/components/AccountMenu.tsx'
import { UserSwitcher } from '@/presentation/modules/auth/index.ts'
import { ChatWidget } from '@/presentation/modules/chat/ChatWidget.tsx'
import { SessionBoundary, useSession } from '@/presentation/providers/SessionProvider.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'

const sections = [
  { href: '/verify', label: 'Hàng chờ xác minh', Icon: ClipboardCheck },
  { href: '/verify/change-requests', label: 'Đề nghị sửa', Icon: FilePenLine },
  { href: '/verify/my-work', label: 'Việc của tôi', Icon: Bookmark },
]
const detailLabels = { project: 'Hồ sơ xác minh', profile: 'Hồ sơ tài khoản', password: 'Đổi mật khẩu' }

function VerifierNavigation({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Điều hướng xác minh" className="px-3 py-4">
      <ul className="space-y-1">
        {sections.map(({ href, label, Icon }) => (
          <li key={href}>
            <Link href={href} onClick={onNavigate} aria-current={path === href ? 'page' : undefined} className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary">
              <Icon className="size-4.5 shrink-0" aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function VerifierShell({ children, detail }: { children: React.ReactNode; detail?: AdminDetail }) {
  const path = usePathname()
  const { user, revision } = useSession()
  const isVerifier = user?.role === 'verifier'
  const [menuOpen, setMenuOpen] = useState(false)
  const title = detail ? detailLabels[detail] : sections.find((section) => section.href === path)?.label

  return (
    <div className="min-h-dvh bg-muted/30">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">Bỏ qua điều hướng</a>
      <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b bg-card px-2 sm:gap-3 sm:px-4 lg:px-5">
        {isVerifier && (
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon-lg" aria-label="Mở điều hướng xác minh" className="shrink-0 lg:hidden"><Menu aria-hidden="true" /></Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto">
              <SheetHeader><SheetTitle>Khu xác minh</SheetTitle><SheetDescription className="sr-only">Chọn danh sách công việc xác minh.</SheetDescription></SheetHeader>
              <VerifierNavigation path={path} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
        )}
        <Link href={isVerifier ? '/verify' : '/'} className="flex shrink-0 items-center gap-2 rounded-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary lg:w-[calc(15rem-2.5rem)]">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sun text-foreground dark:text-black" aria-hidden="true"><Sun className="size-4.5" /></span>
          <span className="text-sm whitespace-nowrap sm:text-base">Gom Nắng</span>
        </Link>
        {isVerifier && <div className="hidden min-w-0 items-center gap-2 border-l pl-4 text-sm lg:flex">
          <span className="text-muted-foreground">Khu xác minh</span>
          {title && <><span aria-hidden="true" className="text-muted-foreground">/</span><span className="truncate font-medium">{title}</span></>}
        </div>}
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <ThemeToggle />
          {isMockMode ? <UserSwitcher /> : <AccountMenu />}
        </div>
      </header>
      <div className={cn('min-w-0', isVerifier && 'lg:grid lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[15rem_minmax(0,1fr)]')}>
        {isVerifier && <aside className="hidden border-r bg-card lg:block">
          <div className="sticky top-16 max-h-[calc(100dvh-4rem)] overflow-y-auto"><VerifierNavigation path={path} /></div>
        </aside>}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[100rem] min-w-0 px-4 pt-5 pb-12 sm:px-6 sm:pt-7 lg:px-8">
          <SessionBoundary>{children}</SessionBoundary>
        </main>
      </div>
      {isVerifier && detail === 'project' && <ChatWidget key={revision} contextualOnly />}
    </div>
  )
}
