/**
 * Purchase / Sale entry calculations. All inputs and outputs are integers
 * (centimeters, paisa, basis points), so results are exact and rounding
 * happens exactly once per step, to the nearest paisa (half rounds up).
 *
 *   Net Meters        = Meters − Rejection − L-Short
 *   Total (w/o GST)   = Net Meters × Rate                 → rounded to paisa
 *   GST Amount        = Total (w/o GST) × GST% / 100      → rounded to paisa
 *   Total (with GST)  = Total (w/o GST) + GST Amount
 */

export interface TradeCalcInput {
  metersCm: number
  lShortCm: number
  rejectionCm: number
  /** null = no rate yet: the amounts are 0 */
  ratePaisa: number | null
  gstApplicable: boolean
  gstRateBp: number
}

export interface TradeCalcResult {
  netMetersCm: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
}

/** Integer division rounded half-up, for non-negative operands. Uses BigInt so large products stay exact. */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): number {
  if (numerator < 0n || denominator <= 0n) throw new RangeError('divRoundHalfUp expects non-negative operands')
  const q = (numerator * 2n + denominator) / (denominator * 2n)
  return Number(q)
}

export function netMeters(metersCm: number, lShortCm: number, rejectionCm: number): number {
  return metersCm - lShortCm - rejectionCm
}

/** Net meters (cm) × rate (paisa per meter) → paisa. cm × paisa/m = paisa × 100, so divide by 100. */
export function amountForMeters(netMetersCm: number, ratePaisa: number): number {
  if (netMetersCm <= 0 || ratePaisa <= 0) return 0
  return divRoundHalfUp(BigInt(netMetersCm) * BigInt(ratePaisa), 100n)
}

/** amount (paisa) × rate (basis points) / 10000 → paisa. */
export function gstFor(amountPaisa: number, gstRateBp: number): number {
  if (amountPaisa <= 0 || gstRateBp <= 0) return 0
  return divRoundHalfUp(BigInt(amountPaisa) * BigInt(gstRateBp), 10000n)
}

/** An investor's part of a purchase: amount × share% (basis points), rounded to the paisa. */
export function shareOf(amountPaisa: number, shareBp: number): number {
  if (amountPaisa <= 0 || shareBp <= 0) return 0
  return divRoundHalfUp(BigInt(amountPaisa) * BigInt(shareBp), 10000n)
}

export function calculateTrade(input: TradeCalcInput): TradeCalcResult {
  const netMetersCm = netMeters(input.metersCm, input.lShortCm, input.rejectionCm)
  const amountExGstPaisa = amountForMeters(netMetersCm, input.ratePaisa ?? 0)
  const gstAmountPaisa = input.gstApplicable ? gstFor(amountExGstPaisa, input.gstRateBp) : 0
  return {
    netMetersCm,
    amountExGstPaisa,
    gstAmountPaisa,
    amountIncGstPaisa: amountExGstPaisa + gstAmountPaisa
  }
}
