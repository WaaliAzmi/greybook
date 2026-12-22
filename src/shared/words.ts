/** Amounts in words for bills, in the lakh / crore system: "Rupees One Lakh Twenty Thousand Only". */

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

/** 1..99 */
function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!
  const t = TENS[Math.floor(n / 10)]!
  return n % 10 ? `${t} ${ONES[n % 10]}` : t
}

/** 1..999 */
function belowThousand(n: number): string {
  const h = Math.floor(n / 100)
  const rest = n % 100
  return [h ? `${ONES[h]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ')
}

/** A whole number in words, lakh / crore style. 0 → "Zero". */
export function numberInWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Cannot write ${n} in words`)
  if (n === 0) return 'Zero'
  const crore = Math.floor(n / 10_000_000)
  const lakh = Math.floor((n % 10_000_000) / 100_000)
  const thousand = Math.floor((n % 100_000) / 1000)
  const rest = n % 1000
  return [
    crore ? `${numberInWords(crore)} Crore` : '',
    lakh ? `${belowHundred(lakh)} Lakh` : '',
    thousand ? `${belowHundred(thousand)} Thousand` : '',
    rest ? belowThousand(rest) : ''
  ]
    .filter(Boolean)
    .join(' ')
}

/** Paisa as "Rupees … and … Paisa Only". */
export function amountInWords(paisa: number): string {
  const rupees = Math.floor(Math.abs(paisa) / 100)
  const p = Math.abs(paisa) % 100
  return `Rupees ${numberInWords(rupees)}${p ? ` and ${numberInWords(p)} Paisa` : ''} Only`
}
