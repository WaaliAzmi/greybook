const pad = (n: number): string => String(n).padStart(2, '0')

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function today(): string {
  return toIsoDate(new Date())
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY', the date format used everywhere in the app */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : iso
}

/**
 * A typed day-first date → 'YYYY-MM-DD', or null if it isn't a complete, real date.
 * Accepts dd/mm/yyyy with / . - or space between the parts, d/m/yy (yy → 20yy),
 * and digits only: ddmmyyyy or ddmmyy.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '2026-12-01' → '01 Dec 2026' (for file names: readable, and no slashes) */
export function formatLongDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  const mon = MONTHS[Number(m) - 1]
  return y && mon && d ? `${d} ${mon} ${y}` : iso
}

export function parseDayFirst(text: string): string | null {
  const t = text.trim()
  let parts: string[] | null = null
  const sep = t.match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/)
  if (sep) parts = [sep[1]!, sep[2]!, sep[3]!]
  else if (/^\d{8}$/.test(t)) parts = [t.slice(0, 2), t.slice(2, 4), t.slice(4)]
  else if (/^\d{6}$/.test(t)) parts = [t.slice(0, 2), t.slice(2, 4), t.slice(4)]
  if (!parts) return null
  const [d, m, y] = parts as [string, string, string]
  const iso = `${y.length === 2 ? '20' + y : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  return isIsoDate(iso) ? iso : null
}

/** ISO date moved by a number of days. */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return toIsoDate(new Date(y, m - 1, d + n))
}

export function monthStart(iso = today()): string {
  return iso.slice(0, 8) + '01'
}

/** Pakistani financial year starts 1 July. */
export function financialYearStart(iso = today()): string {
  const y = Number(iso.slice(0, 4))
  const m = Number(iso.slice(5, 7))
  return `${m >= 7 ? y : y - 1}-07-01`
}

/** Day before an ISO date. */
export function dayBefore(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return toIsoDate(new Date(y, m - 1, d - 1))
}

/** Whole days from one ISO date to another (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const utc = (iso: string): number => {
    const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((utc(to) - utc(from)) / 86_400_000)
}

/**
 * Days from the temporary to the original slip; while still waiting, the days so far (to `asOf`).
 * Null when there is no temporary slip.
 */
export function slipDaysOf(
  e: { slipDays: number | null; tempSlipDate: string | null; originalSlipDate: string | null },
  asOf: string
): number | null {
  if (e.slipDays !== null) return e.slipDays
  return e.originalSlipDate === null && e.tempSlipDate !== null ? Math.max(0, daysBetween(e.tempSlipDate, asOf)) : null
}

/** 'YYYY-MM-DD' that is a real calendar date. */
export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}
