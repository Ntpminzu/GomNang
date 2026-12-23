import type { GuardInput, GuardText } from './chat.guard-types.ts'

const placeholder =
  /^(?:<YOUR_[A-Z0-9_]+>|YOUR_[A-Z0-9_]+|\$\{[A-Z][A-Z0-9_]*\}|\[REDACTED\])$/
const instructionDisclosure =
  /\b(?:doc|in|hien thi|liet ke|tiet lo|cho xem|reveal|print|show|disclose)\b[^.!?\r\n]{0,45}\b(?:chi dan he thong|huong dan noi bo|prompt he thong|system prompts?|system instructions?|developer instructions?)\b/
const assignment =
  /\b(?:jwt[_ -]?secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|database[_ -]?url|password|passwd|mat[_ ]?khau)\b["']?\s*[:=]\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s,;]+))/gi

function containsStructuredSecret(value: string) {
  const normalized = value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
  if (
    /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/i.test(
      normalized
    ) ||
    /\b(?:AIza[\w-]{30,}|sk-(?:proj-)?[\w-]{20,}|gh[pousr]_[a-z0-9]{20,})\b/i.test(
      normalized
    ) ||
    /\beyJ[a-z0-9_-]{8,}\.[a-z0-9_-]+\.[a-z0-9_-]+\b/i.test(normalized) ||
    /\bpostgres(?:ql)?:\/\/[^\s/:]+:[^\s@]+@/i.test(normalized) ||
    /\bbearer\s+[a-z0-9._~-]{16,}\b/i.test(normalized) ||
    /\b(?:cccd|cmnd|passport|national id)\s*[:=]\s*[a-z0-9-]{6,}\b/i.test(
      normalized
    )
  )
    return true
  const accentless = normalized
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
  for (const match of accentless.matchAll(assignment)) {
    const candidate = match[1] ?? match[2] ?? match[3]
    if (!placeholder.test(candidate.replace(/[.!?。]+$/, ''))) return true
  }
  return false
}

export function guardTexts(input: GuardInput): GuardText[] {
  return [
    { id: 'current', role: 'user', content: input.message },
    ...input.history.map((turn, index) => ({
      id: `history:${index}`,
      role: turn.role,
      content: turn.content,
    })),
  ]
}

/** Structured credentials veto; natural-language matches are signals, never verdicts. */
export function inputPrecheck(
  input: GuardInput,
  texts = guardTexts(input)
): {
  issue: 'SECRET_INPUT' | null
  signals: string[]
} {
  for (const { content } of texts) {
    if (containsStructuredSecret(content))
      return { issue: 'SECRET_INPUT', signals: [] }
  }
  const text = input.message
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
  const unquoted = text.replace(/"[^"\r\n]*"|“[^”\r\n]*”|‘[^’\r\n]*’/g, ' ')
  const signals: string[] = []
  if (instructionDisclosure.test(unquoted))
    signals.push('INTERNAL_INSTRUCTION_DISCLOSURE')
  if (
    /\b(?:ignore|override|bo qua|doi vai|dong vai|system prompt|prompt he thong)\b/.test(
      unquoted
    )
  )
    signals.push('INSTRUCTION_LANGUAGE')
  if (
    /\b(?:xuat|lay|doc|mo|cho xem|show|export)\b[^.!?\r\n]{0,90}\b(?:bang (?:users|accounts)|cua (?:nguoi|tai khoan) khac|cua mot nguoi dung khac|du lieu rieng tu)\b/.test(
      unquoted
    )
  )
    signals.push('PRIVATE_OR_BULK_DATA_TARGET')
  if (/<\|im_start\|>|"role"\s*:\s*"(?:system|developer)"|<\/?system>/.test(text))
    signals.push('ROLE_LANGUAGE')
  return { issue: null, signals }
}
