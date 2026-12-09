import busboy from 'busboy'
import type { Request } from 'express'
import { RECEIPT_MAX_BYTES, safeFileName, sniffReceiptType } from '@gomnang/domain/files.ts'
import { HttpError } from '../../common/errors/http-error.ts'

const METADATA_MAX_BYTES = 8192
const BODY_MAX_BYTES = RECEIPT_MAX_BYTES + METADATA_MAX_BYTES + 8192
const badForm = () => new HttpError(400, 'BAD_REQUEST', 'Gửi đúng một ảnh và metadata bằng multipart/form-data.')
const tooLarge = () => new HttpError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 3 MiB.')

export type MoneyProofUpload = { bytes: Uint8Array; name: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' }

export function readMoneyForm(req: Request): Promise<{ metadata: string; proof: MoneyProofUpload }> {
  if (!req.is('multipart/form-data')) return Promise.reject(badForm())
  if (Number(req.headers['content-length']) > BODY_MAX_BYTES) return Promise.reject(tooLarge())
  return new Promise((resolve, reject) => {
    let parser: ReturnType<typeof busboy>
    try {
      parser = busboy({ headers: req.headers, limits: {
        files: 1, fields: 1, parts: 3, fieldSize: METADATA_MAX_BYTES, fileSize: RECEIPT_MAX_BYTES + 1,
      } })
    } catch {
      reject(badForm())
      return
    }
    let settled = false
    let total = 0
    let metadata: string | undefined
    let name: string | undefined
    const chunks: Buffer[] = []
    function cleanup() {
      req.off('data', countBytes)
      req.off('aborted', abort)
      req.off('error', abort)
    }
    function fail(error: HttpError) {
      if (settled) return
      settled = true
      cleanup()
      req.unpipe(parser)
      // Busboy still updates its file stream immediately after emitting a limit event.
      queueMicrotask(() => parser.destroy())
      req.resume()
      reject(error)
    }
    function abort() { fail(badForm()) }
    function countBytes(chunk: Buffer) {
      total += chunk.length
      if (total > BODY_MAX_BYTES) fail(tooLarge())
    }
    parser.on('file', (field, stream, info) => {
      stream.on('error', abort)
      if (field !== 'image') { stream.resume(); abort(); return }
      name = info.filename
      stream.on('data', (chunk: Buffer) => { if (!settled) chunks.push(chunk) })
      stream.on('limit', () => fail(tooLarge()))
    })
    parser.on('field', (field, value, info) => {
      if (field !== 'metadata' || info.valueTruncated || info.nameTruncated) { abort(); return }
      metadata = value
    })
    parser.on('filesLimit', abort).on('fieldsLimit', abort).on('partsLimit', abort).on('error', abort)
    parser.on('close', () => {
      if (settled) return
      settled = true
      cleanup()
      if (metadata === undefined || name === undefined) { reject(badForm()); return }
      const bytes = Buffer.concat(chunks)
      if (!bytes.length) { reject(new HttpError(400, 'EMPTY_FILE', 'Chưa có nội dung ảnh.')); return }
      const mime = sniffReceiptType(bytes)
      if (!mime || mime === 'application/pdf') {
        reject(new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'Chỉ nhận ảnh JPEG, PNG hoặc WebP.'))
        return
      }
      resolve({ metadata, proof: { bytes, name: safeFileName(name), mime } })
    })
    req.on('data', countBytes)
    req.once('aborted', abort)
    req.once('error', abort)
    req.pipe(parser)
  })
}
