'use client'

import { useEffect, useState } from 'react'
import type { PayoutInput, ProjectInput, ProjectWriteInput } from '@gomnang/domain/types.ts'
import { normalizeProjectAddress } from '@gomnang/domain/project-address.ts'
import { todayInVietnam, validateProject, type FieldErrors } from '@gomnang/domain/validate-project.ts'
import { readDemoModeFromUrl, toApiError, type ApiError, type DemoMode } from '@/libs/api/index.ts'
import { useSession } from '../../../providers/SessionProvider.tsx'
import { isAddressField, toFormState, toInput, type FormState, type NeedDraft } from '../types/project-form.ts'

export function useProjectForm(initial: ProjectInput | undefined, onSubmit: (input: ProjectWriteInput, mode: DemoMode) => Promise<void>) {
  const [mode, setMode] = useState<DemoMode>('normal')
  /** `undefined` = chưa đọc xong phiên; `null` = khách chưa đăng nhập. */
  const { user, ready } = useSession()
  const [form, setForm] = useState<FormState>(() => toFormState(initial))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<ApiError | null>(null)

  useEffect(() => setMode(readDemoModeFromUrl()), [])

  const hasMoneyItem = form.needItems.some((n) => n.kind === 'money')
  const normalizedAddress = normalizeProjectAddress(form.address)
  const suggestedLocation = normalizedAddress.ok ? normalizedAddress.location : (form.address.detail.trim() || initial?.location || '')

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }))
  const updatePayout = (patch: Partial<PayoutInput>) => setForm((f) => ({ ...f, payout: { ...f.payout, ...patch } }))
  const updateNeed = (index: number, patch: Partial<NeedDraft>) =>
    setForm((f) => ({ ...f, needItems: f.needItems.map((n, i) => (i === index ? { ...n, ...patch } : n)) }))

  function showErrors(found: FieldErrors) {
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) document.getElementById(first)?.focus()
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user) return
    const input = toInput(form)
    // Ngày hôm nay lấy lúc bấm nút, không lấy lúc render — tránh lệch HTML giữa máy chủ và trình duyệt.
    const { location: _location, ...found } = validateProject({ ...input, address: undefined, location: suggestedLocation }, { today: todayInVietnam(), coordinatorId: user.id })
    if (!normalizedAddress.ok) Object.assign(found, normalizedAddress.errors)
    setSubmitError(null)
    showErrors(found)
    if (Object.keys(found).length > 0) return

    setSubmitting(true)
    try {
      await onSubmit(input, mode)
    } catch (err) {
      const apiError = toApiError(err)
      // Máy chủ kiểm lại vẫn thấy sai: hiện lỗi theo từng ô, y như lỗi bắt được ở trình duyệt.
      if (apiError.status === 422 && apiError.details) showErrors(apiError.details)
      else if (apiError.status === 400 && apiError.details && Object.keys(apiError.details).some(isAddressField)) showErrors(apiError.details)
      else setSubmitError(apiError)
      setSubmitting(false)
    }
  }

  const errorList = Object.entries(errors)
  return { mode, user, ready, form, errors, submitting, submitError, hasMoneyItem, suggestedLocation, update, updatePayout, updateNeed, handleSubmit, errorList, setForm }
}
