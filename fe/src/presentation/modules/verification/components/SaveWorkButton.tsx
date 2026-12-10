import { Bookmark, BookmarkCheck } from 'lucide-react'
import { Button } from '@/presentation/components/ui/button.tsx'

export function SaveWorkButton({ name, saved, onChange }: { name: string; saved: boolean; onChange: (saved: boolean) => void }) {
  const label = saved ? 'Bỏ lưu' : 'Lưu để xem tiếp'
  return (
    <Button type="button" variant="ghost" className="min-h-10" aria-label={`${label} · ${name}`} onClick={() => onChange(!saved)}>
      {saved ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
      {label}
    </Button>
  )
}
