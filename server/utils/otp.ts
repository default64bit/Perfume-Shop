export type OtpRecord = {
  code: string
  issuedAt: number
  attempts: number
  lastSentAt: number
}

const store = new Map<string, OtpRecord>()

const TTL_MS = 2 * 60 * 1000
const RESEND_INTERVAL_MS = 30 * 1000
const MAX_ATTEMPTS = 10

export function requestOtp(phone: string, testMode = process.env.SMS_PROVIDER === 'test') {
  const now = Date.now()
  const existing = store.get(phone)

  if (existing && now - existing.issuedAt < TTL_MS) {
    if (now - existing.lastSentAt < RESEND_INTERVAL_MS) {
      return { ok: false as const, reason: 'too_soon' as const, record: existing }
    }
    existing.lastSentAt = now
    return {
      ok: true as const,
      resent: true as const,
      code: testMode ? existing.code : undefined,
      record: existing,
    }
  }

  const code = String(Math.floor(100000 + Math.random() * 900000))
  const record: OtpRecord = {
    code,
    issuedAt: now,
    attempts: 0,
    lastSentAt: now,
  }
  store.set(phone, record)
  return {
    ok: true as const,
    resent: false as const,
    code: testMode ? code : undefined,
    record,
  }
}

export function verifyOtp(phone: string, code: string) {
  const record = store.get(phone)
  if (!record) return { ok: false as const, reason: 'missing' as const }
  if (Date.now() - record.issuedAt > TTL_MS) {
    store.delete(phone)
    return { ok: false as const, reason: 'expired' as const }
  }
  if (record.attempts >= MAX_ATTEMPTS) {
    return { ok: false as const, reason: 'too_many' as const }
  }
  if (code !== record.code) {
    record.attempts += 1
    if (record.attempts >= MAX_ATTEMPTS) {
      return { ok: false as const, reason: 'too_many' as const, attempts: record.attempts }
    }
    return { ok: false as const, reason: 'wrong' as const, attempts: record.attempts }
  }
  store.delete(phone)
  return { ok: true as const }
}

export function getOtpStoreForTests() {
  return store
}
