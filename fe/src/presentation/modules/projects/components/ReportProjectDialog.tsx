'use client'

import { useState } from 'react'
import { REPORT_CATEGORIES } from '@gomnang/domain/project-reports.ts'
import { request } from '@/libs/api/client.ts'
import { Field, TextDialog } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'

export function ReportProjectDialog({ id }: { id: string }) {
  const [category, setCategory] = useState<keyof typeof REPORT_CATEGORIES>('khac')
  return <TextDialog id="project-report" title="Báo cáo nội dung dự án" label="Mô tả vấn đề" minLength={10} maxLength={1000}
    description={<><p>Chủ dự án không thấy ai đã gửi báo cáo.</p><Field id="report-category" label="Loại báo cáo">
      <NativeSelect id="report-category" value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
        {Object.entries(REPORT_CATEGORIES).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
      </NativeSelect>
    </Field></>}
    submitLabel="Gửi báo cáo" success="Đã gửi báo cáo. Bạn có thể xem trạng thái trong Báo cáo của tôi."
    onSubmit={(description) => request(`/api/projects/${encodeURIComponent(id)}/reports`, { method: 'POST', body: { category, description } })} onDone={() => undefined}>
    <Button size="lg" variant="outline">Báo cáo dự án</Button>
  </TextDialog>
}
