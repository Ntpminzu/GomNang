'use client'

import { useEffect, useRef, useState } from 'react'
import { Eraser, Undo2 } from 'lucide-react'
import { canvasToJpeg } from '@/libs/utils/image.ts'
import { Button } from '@/presentation/components/ui/button.tsx'

type Rect = { x: number; y: number; w: number; h: number }

/**
 * Tô đen vùng nhạy cảm trên một BẢN SAO ảnh giao dịch (C3, design system 3.13): kéo chuột/ngón tay để vẽ khung.
 * Ảnh gốc không bị sửa; `onChange` nhận bản đã che (JPEG) sau mỗi lần vẽ, null khi chưa che gì.
 */
export function RedactCanvas({ source, onChange }: { source: Blob; onChange: (redacted: Blob | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<ImageBitmap | null>(null)
  const [rects, setRects] = useState<Rect[]>([])
  const [drag, setDrag] = useState<Rect | null>(null)

  useEffect(() => {
    let bitmap: ImageBitmap | null = null
    createImageBitmap(source).then((b) => setImage((bitmap = b)))
    return () => bitmap?.close()
  }, [source])

  // Vẽ lại ảnh + các khung đen ở kích thước gốc; CSS thu nhỏ để vừa màn hình.
  useEffect(() => {
    const c = canvas.current
    if (!c || !image) return
    c.width = image.width
    c.height = image.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    ctx.fillStyle = '#000'
    for (const r of drag ? [...rects, drag] : rects) ctx.fillRect(r.x, r.y, r.w, r.h)
  }, [image, rects, drag])

  useEffect(() => {
    if (!canvas.current || !image) return
    if (rects.length === 0) return onChange(null)
    // Chỉ xuất lại khi danh sách khung đổi, không theo từng lần kéo.
    void canvasToJpeg(canvas.current).then(onChange)
  }, [rects, image]) // onChange cố ý không nằm trong deps

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - box.left) / box.width) * e.currentTarget.width, y: ((e.clientY - box.top) / box.height) * e.currentTarget.height }
  }
  const normalize = (r: Rect): Rect => ({ x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) })

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Kéo để tô đen: <strong>tên người chuyển, số tài khoản cá nhân, số dư</strong>. Người xem chỉ thấy bản đã che.
      </p>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Ảnh giao dịch, đã che ${rects.length} vùng`}
        className="h-auto w-full cursor-crosshair touch-none rounded-lg border"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = point(e)
          setDrag({ x: p.x, y: p.y, w: 0, h: 0 })
        }}
        onPointerMove={(e) => drag && setDrag({ ...drag, w: point(e).x - drag.x, h: point(e).y - drag.y })}
        onPointerUp={() => {
          if (drag && Math.abs(drag.w) > 4 && Math.abs(drag.h) > 4) setRects((r) => [...r, normalize(drag)])
          setDrag(null)
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={rects.length === 0} onClick={() => setRects((r) => r.slice(0, -1))}>
          <Undo2 aria-hidden="true" />
          Hoàn tác
        </Button>
        <Button type="button" variant="ghost" disabled={rects.length === 0} onClick={() => setRects([])}>
          <Eraser aria-hidden="true" />
          Xoá hết
        </Button>
      </div>
    </div>
  )
}
