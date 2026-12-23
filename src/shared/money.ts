/**
 * Fixed-point helpers. Everything is stored as integers:
 *   money   → paisa        (Rs 145.50  → 14550)
 *   meters  → centimeters  (1,250.5 m  → 125050)
 *   GST %   → basis points (5%         → 500)
 * Parsing goes through strings so "0.1" never becomes 0.1000000001.
 */

/**
 * Parse a user-typed decimal string into an integer scaled by 10^decimals.
 * Returns null when the text is not a valid non-negative number or has
 * more decimal places than allowed.
 */
export function parseScaled(text: string, decimals: number): number | null {
  const s = text.replace(/,/g, '').trim()
  if (s === '') return null
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s)
  if (!m) return null
  const whole = m[1] ?? ''
  const frac = m[2] ?? ''
  if (whole === '' && frac === '') return null
  if (frac.length > decimals) return null
  const digits = (whole || '0') + frac.padEnd(decimals, '0')
  const n = Number(digits)
  if (!Number.isSafeInteger(n)) return null
  return n
}

export const parseMoney = (text: string): number | null => parseScaled(text, 2)
export const parseMeters = (text: string): number | null => parseScaled(text, 2)
export const parsePercent = (text: string): number | null => parseScaled(text, 2)

/** Group the integer part with commas: 1250000 → "1,250,000". */
function groupThousands(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Format a scaled integer with a fixed number of decimals and comma grouping. */
export function formatScaled(value: number, decimals: number, grouping = true): string {
  const negative = value < 0
  const abs = Math.abs(Math.trunc(value))
  const divisor = 10 ** decimals
  const intPart = Math.floor(abs / divisor).toString()
  const fracPart = decimals > 0 ? '.' + (abs % divisor).toString().padStart(decimals, '0') : ''
  const body = (grouping ? groupThousands(intPart) : intPart) + fracPart
  return negative ? '-' + body : body
}

/** 125000050 → "1,250,000.50" */
export const formatAmount = (paisa: number): string => formatScaled(paisa, 2)

/** 125000050 → "Rs 1,250,000.50" (negatives as "-Rs 5.00") */
export function formatRs(paisa: number): string {
  return paisa < 0 ? '-Rs ' + formatAmount(-paisa) : 'Rs ' + formatAmount(paisa)
}

/** 125050 → "1,250.50" */
export const formatMeters = (cm: number): string => formatScaled(cm, 2)

/** 500 → "5.00" */
export const formatPercent = (bp: number): string => formatScaled(bp, 2)

/** Scaled integer → plain editable text without grouping: 14550 → "145.50", 0 → "0". */
export function toEditText(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined) return ''
  if (value === 0) return '0'
  const s = formatScaled(value, decimals, false)
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}

/** Signed balance (+ = Dr, − = Cr) → { amount, side }. */
export function splitBalance(signedPaisa: number): { amountPaisa: number; side: 'Dr' | 'Cr' | '' } {
  if (signedPaisa > 0) return { amountPaisa: signedPaisa, side: 'Dr' }
  if (signedPaisa < 0) return { amountPaisa: -signedPaisa, side: 'Cr' }
  return { amountPaisa: 0, side: '' }
}

/** Dr / Cr in plain Urdu, for a person who turned "Urdu Dr / Cr" on in Settings. */
export const URDU_SIDES = { Dr: 'قابل وصول', Cr: 'قابلِ ادائیگی' } as const

/** The screen's choice (set by the app for the logged-in person); prints pass their own. */
let urduSides = false
export function setUrduSides(on: boolean): void {
  urduSides = on
}
export const urduSidesOn = (): boolean => urduSides

/** "Dr" / "Cr", or their Urdu words. */
export function sideText(side: 'Dr' | 'Cr', urdu: boolean = urduSides): string {
  return urdu ? URDU_SIDES[side] : side
}

/** Signed balance → "12,500.00 Dr" / "800.00 Cr" / "0.00" (or the Urdu words for Dr / Cr) */
export function formatBalance(signedPaisa: number, urdu: boolean = urduSides): string {
  const { amountPaisa, side } = splitBalance(signedPaisa)
  return side ? `${formatAmount(amountPaisa)} ${sideText(side, urdu)}` : formatAmount(0)
}
