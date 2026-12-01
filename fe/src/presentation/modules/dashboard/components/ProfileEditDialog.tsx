'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Pencil } from 'lucide-react'
import type { Profile } from '@gomnang/domain/dashboard.ts'
import { normalizeBio, PROFILE_LIMITS, validateProfile } from '@gomnang/domain/profile.ts'
import { updateMyProfile, type DemoMode } from '@/libs/api/index.ts'
import { renameSessionUser } from '@/libs/session/index.ts'
import { ErrorAlert, Field, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'

/** TK-05: chủ hồ sơ sửa tên hiển thị và giới thiệu. Lỗi giữ nguyên nội dung đã gõ. */
export function ProfileEditDialog({ profile, mode }: { profile: Profile; mode: DemoMode }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ displayName: profile.name, bio: profile.bio })
  const [localErrors, setErrors] = useState<Record<string, string>>({})
  const { busy, error, run, clear } = useAction()
  // Máy chủ trả 400 kèm details theo tên ô (SCRUM-79): hiện lỗi dưới ô, giống lỗi bắt ở trình duyệt.
  const serverErrors = error?.status === 400 ? error.details : undefined
  const errors = serverErrors ?? localErrors

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const found = validateProfile(form)
    clear()
    setErrors(found)
    if (Object.keys(found).length > 0) return document.getElementById(Object.keys(found)[0])?.focus()
    run(
      () => updateMyProfile(form, mode),
      () => {
        toast.success('Đã lưu hồ sơ.')
        setOpen(false)
        // Đổi tên trong phiên làm trang tải lại hồ sơ mới (SessionBoundary gắn key theo phiên).
        renameSessionUser(form.displayName.trim())
      },
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setForm({ displayName: profile.name, bio: profile.bio })
        else { clear(); setErrors({}) }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Pencil aria-hidden="true" />
          Sửa hồ sơ
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Sửa hồ sơ</DialogTitle>
            <DialogDescription>Tên và giới thiệu hiện công khai trên hồ sơ của bạn.</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={serverErrors ? null : error} />
          <Field id="displayName" label="Tên hiển thị" required error={errors.displayName} hint={`${PROFILE_LIMITS.nameMin}–${PROFILE_LIMITS.nameMax} ký tự`}>
            <Input
              {...a11yProps('displayName', errors.displayName, true)}
              maxLength={PROFILE_LIMITS.nameMax}
              autoComplete="name"
              className="h-10"
              value={form.displayName}
              onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
            />
          </Field>
          <Field id="bio" label="Giới thiệu" error={errors.bio} hint={`${normalizeBio(form.bio).length}/${PROFILE_LIMITS.bioMax} ký tự · không bắt buộc`}>
            <Textarea
              {...a11yProps('bio', errors.bio, true)}
              rows={4}
              maxLength={PROFILE_LIMITS.bioMax}
              placeholder="Bạn thường góp sức ở đâu, việc gì?"
              className="min-h-24 text-base"
              value={form.bio}
              onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
            />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">Huỷ</Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu hồ sơ'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
