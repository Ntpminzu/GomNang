'use client'

import { PageHeader } from '@/presentation/components/index.ts'
import { ChangeRequestQueue } from '@/presentation/modules/verification/components/ChangeRequestQueue.tsx'

export default function Page() {
  return (
    <>
      <PageHeader title="Đề nghị sửa" description="Đối chiếu các thay đổi được đề nghị trên dự án đã công khai." />
      <ChangeRequestQueue />
    </>
  )
}
