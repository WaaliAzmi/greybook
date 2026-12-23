/**
 * Finding a party named in free-typed Remarks ("NOOR WEAVING", "KHAN", "A B W", "SALMAN TEXTILE"),
 * where the spelling seldom matches the party's name exactly.
 *
 * A remark names a party when, ignoring common words (Weaving, Textile, Sahab, …):
 *  - one of its words is one of the party's words, give or take a typo (one letter in a short word,
 *    two in a word of 6 letters or more, or a few letters left out: "SLMAN" for "SALMAAN"); or
 *  - its initials are the party's ("A B W", "AB WEAVING" and "A.B.W").
 * A remark that could mean more than one party names none of them.
 */

const COMMON = new Set([
  'WEAVING', 'WEAVINGS', 'WEVING', 'WEAVER', 'WEAVERS', 'TEXTILE', 'TEXTILES', 'TEXTAIL', 'TEXTAILS', 'TEXTAEL',
  'MILL', 'MILLS', 'SAHAB', 'SAHIB', 'SB', 'AND', 'THE', 'CO', 'COMPANY', 'TRADERS', 'TRADER', 'TRADING',
  'INDUSTRIES', 'FABRIC', 'FABRICS', 'PVT', 'LTD', 'MR', 'HOME'
])

const words = (s: string): string[] =>
  s
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean)

/** words that tell parties apart */
const telling = (s: string): string[] => words(s).filter((w) => w.length >= 3 && !COMMON.has(w))

/** initials, keeping words of 1–2 letters whole: "A B WEAVING", "AB WEAVING" and "A.B.W" → "ABW" */
const initials = (s: string): string => words(s).map((w) => (w.length <= 2 ? w : w[0])).join('')

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[b.length]!
}

/** every letter of `short` appears in `long`, in order */
const inOrder = (short: string, long: string): boolean => {
  let i = 0
  for (const ch of long) if (ch === short[i]) i++
  return i === short.length
}

const sameWord = (a: string, b: string): boolean => {
  if (a === b) return true
  const shorter = Math.min(a.length, b.length)
  if (shorter < 4) return false
  if (editDistance(a, b) <= (shorter >= 6 ? 2 : 1)) return true
  return shorter >= 5 && Math.abs(a.length - b.length) <= 2 && (a.length < b.length ? inOrder(a, b) : inOrder(b, a))
}

/** Does the remark name this party? */
export function remarkNamesParty(remark: string | null | undefined, partyName: string): boolean {
  if (!remark || !remark.trim()) return false
  const r = initials(remark)
  if (r.length >= 3 && (r === initials(partyName) || r === words(partyName).join(''))) return true
  const theirs = telling(partyName)
  return telling(remark).some((w) => theirs.some((x) => sameWord(w, x)))
}

/** The one party of `names` the remark names, or null when it names none or more than one. */
export function partyNamedIn(remark: string | null | undefined, names: Iterable<string>): string | null {
  if (!remark || !remark.trim()) return null
  let found: string | null = null
  for (const n of new Set(names)) {
    if (!remarkNamesParty(remark, n)) continue
    if (found !== null) return null
    found = n
  }
  return found
}
