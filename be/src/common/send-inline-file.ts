import type { Response } from 'express'

export function sendInlineFile(res: Response, file: { mime: string; name: string; data: Uint8Array }) {
  res.set({
    'content-type': file.mime,
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    // File người dùng tải lên được phục vụ cùng origin với API: chặn mọi script nếu ai đó mở thẳng link.
    'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  })
  res.end(Buffer.from(file.data))
}
