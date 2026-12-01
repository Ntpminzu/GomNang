'use client'

import { toast } from 'sonner'
import type { NeedItem } from '@gomnang/domain/types.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { useContributionUpdates } from '../use-contribution-updates.ts'
import type { PanelProps } from '@/presentation/types/project-panels.ts'

export function TransferInstructionsDialog({ project, mode, need }: Pick<PanelProps, 'project' | 'mode'> & { need: NeedItem }) {
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline">Xem hướng dẫn chuyển khoản</Button></DialogTrigger>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Hướng dẫn chuyển khoản</DialogTitle>
          <DialogDescription>Hạng mục {need.label}</DialogDescription>
        </DialogHeader>
        <TransferDetails initial={project} mode={mode} needItemId={need.id} />
      </DialogContent>
    </Dialog>
  )
}

function TransferDetails({ initial, mode, needItemId }: {
  initial: PanelProps['project']; mode: PanelProps['mode']; needItemId: string
}) {
  const { project } = useContributionUpdates(initial, mode)
  const info = project?.transferInstructions
  if (!info?.eligibleNeedItemIds.includes(needItemId)) return <p>Hướng dẫn chuyển khoản hiện không khả dụng.</p>
  return (
    <dl className="min-w-0 space-y-3">
      <div><dt>Ngân hàng</dt><dd className="font-semibold">{info.bankName}</dd></div>
      <div><dt>Chủ tài khoản</dt><dd className="break-words font-semibold">{info.accountName}</dd></div>
      <CopyRow label="Số tài khoản" value={info.accountNumber} />
      <CopyRow label="Nội dung chuyển" value={info.suggestedContent} />
    </dl>
  )
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0"><dt>{label}</dt><dd className="break-all font-mono font-semibold">{value}</dd></div>
      <Button type="button" variant="outline" size="sm" aria-label={`Sao chép ${label.toLowerCase()}`} onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          toast.success('Đã sao chép.')
        } catch {
          toast.error('Chưa sao chép được. Bạn có thể chọn và sao chép trực tiếp.')
        }
      }}>Sao chép</Button>
    </div>
  )
}
