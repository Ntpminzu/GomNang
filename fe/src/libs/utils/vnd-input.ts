export const VND_INPUT_HINT = 'Ví dụ: 125000 hoặc 125.000 VND.'
export const VND_INPUT_ERROR = 'Nhập số tiền nguyên dương, ví dụ: 125000 hoặc 125.000.'

export function parseVndInput(raw: string): number | null {
  const text = raw.trim()
  if (!/^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(text)) return null
  const value = Number(text.replaceAll('.', ''))
  return Number.isSafeInteger(value) && value > 0 ? value : null
}
