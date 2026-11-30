'use client'
import { useCallback, useEffect, useState } from 'react'

/**
 * Bộ lọc dạng chuỗi nằm trên URL (giống ProjectListPage): tải lại hay gửi link vẫn giữ nguyên.
 * `ready` = đã đọc URL; chưa ready thì chưa gọi API và chưa ghi đè URL.
 * `clean` lọc giá trị lạ trên URL về mặc định.
 */
export function useUrlFilters<T extends Record<string, string> & { page: string }>(defaults: T, clean: (raw: T) => T) {
  const [filters, setFilters] = useState<T>(defaults)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const raw = Object.fromEntries(Object.keys(defaults).map((key) => [key, q.get(key) ?? defaults[key]])) as T
    setFilters(clean(raw))
    setReady(true)
    // Chỉ đọc URL một lần lúc mở trang.
  }, [])

  useEffect(() => {
    if (!ready) return
    const q = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) if (value && value !== defaults[key]) q.set(key, value)
    const search = q.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}`)
  }, [ready, filters, defaults])

  /** Đổi điều kiện lọc thì về trang 1. */
  const change = useCallback((patch: Partial<T>) => setFilters((f) => ({ ...f, page: '1', ...patch })), [])
  return { filters, change, ready }
}

/** Query string cho API: bỏ ô trống. */
export function toQuery(params: Record<string, string>) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== ''))
  const s = q.toString()
  return s ? `?${s}` : ''
}
