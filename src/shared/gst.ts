/**
 * Which GST rate a purchase / sale uses.
 *
 * - The rate is set once in Settings and applied to every NEW entry.
 * - Every entry stores its own rate, so changing Settings never touches entries already saved.
 *   Editing an old entry keeps the rate it was saved with.
 * - On any single entry the user can override the rate; the override applies to that entry only.
 */

export interface StoredGst {
  gstApplicable: boolean
  gstRateBp: number
}

/** The rate an entry uses when the user does not override it. */
export function baseGstRate(entry: StoredGst | null, settingsGstBp: number): number {
  return entry && entry.gstApplicable ? entry.gstRateBp : settingsGstBp
}

/** The rate actually used: the override if one is given, otherwise the base rate. Null = invalid override. */
export function effectiveGstRate(baseBp: number, override: boolean, overrideBp: number | null): number | null {
  if (!override) return baseBp
  return overrideBp !== null && overrideBp <= 10000 ? overrideBp : null
}
