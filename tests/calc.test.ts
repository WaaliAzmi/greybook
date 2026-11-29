import { describe, expect, it } from 'vitest'
import { amountForMeters, calculateTrade, divRoundHalfUp, gstFor, netMeters } from '@shared/calc'

describe('netMeters', () => {
  it('subtracts L-Short and Rejection from Meters', () => {
    expect(netMeters(100000, 1250, 750)).toBe(98000) // 1000.00 − 12.50 − 7.50 = 980.00 m
  })
  it('defaults (0, 0) leave meters unchanged', () => {
    expect(netMeters(12345, 0, 0)).toBe(12345)
  })
})

describe('divRoundHalfUp', () => {
  it('rounds half up', () => {
    expect(divRoundHalfUp(5n, 10n)).toBe(1) // 0.5 → 1
    expect(divRoundHalfUp(4n, 10n)).toBe(0) // 0.4 → 0
    expect(divRoundHalfUp(15n, 10n)).toBe(2) // 1.5 → 2
    expect(divRoundHalfUp(25n, 10n)).toBe(3) // 2.5 → 3 (not banker's rounding)
  })
  it('rejects negatives', () => {
    expect(() => divRoundHalfUp(-1n, 10n)).toThrow()
  })
})

describe('amountForMeters', () => {
  it('multiplies net meters by rate exactly', () => {
    // 980.00 m × Rs 145.50 = Rs 142,590.00
    expect(amountForMeters(98000, 14550)).toBe(14259000)
  })
  it('rounds to the nearest paisa', () => {
    // 10.33 m × Rs 12.35 = 127.5755 → Rs 127.58
    expect(amountForMeters(1033, 1235)).toBe(12758)
    // 0.01 m × Rs 0.49 = 0.0049 → Rs 0.00
    expect(amountForMeters(1, 49)).toBe(0)
    // 0.01 m × Rs 0.50 = 0.005 → Rs 0.01 (half up)
    expect(amountForMeters(1, 50)).toBe(1)
  })
  it('avoids floating point error that plain JS math would produce', () => {
    // 1.15 m × Rs 100.10 = 115.115 → 115.12 ; in floats 1.15*100.10 = 115.11499999999998
    expect(amountForMeters(115, 10010)).toBe(11512)
  })
  it('stays exact for very large values', () => {
    // 1,000,000 m × Rs 9,999.99 = Rs 9,999,990,000.00
    expect(amountForMeters(100_000_000, 999_999)).toBe(999_999_000_000)
  })
})

describe('gstFor', () => {
  it('computes 5% GST', () => {
    expect(gstFor(14259000, 500)).toBe(712950) // Rs 142,590 × 5% = Rs 7,129.50
  })
  it('rounds GST to the nearest paisa', () => {
    // Rs 127.58 × 5% = 6.379 → Rs 6.38
    expect(gstFor(12758, 500)).toBe(638)
    // Rs 0.10 × 5% = 0.005 → Rs 0.01
    expect(gstFor(10, 500)).toBe(1)
  })
  it('supports fractional rates like 17.5%', () => {
    expect(gstFor(100000, 1750)).toBe(17500)
  })
  it('is zero for zero rate or zero amount', () => {
    expect(gstFor(0, 500)).toBe(0)
    expect(gstFor(10000, 0)).toBe(0)
  })
})

describe('calculateTrade', () => {
  const base = { metersCm: 100000, lShortCm: 1250, rejectionCm: 750, ratePaisa: 14550, gstRateBp: 500 }

  it('with GST', () => {
    expect(calculateTrade({ ...base, gstApplicable: true })).toEqual({
      netMetersCm: 98000,
      amountExGstPaisa: 14259000,
      gstAmountPaisa: 712950,
      amountIncGstPaisa: 14971950
    })
  })

  it('without GST: total with GST equals total without GST, even if a rate is set', () => {
    const r = calculateTrade({ ...base, gstApplicable: false })
    expect(r.gstAmountPaisa).toBe(0)
    expect(r.amountIncGstPaisa).toBe(r.amountExGstPaisa)
    expect(r.amountExGstPaisa).toBe(14259000)
  })

  it('bills on net meters, not gross meters', () => {
    const gross = calculateTrade({ ...base, lShortCm: 0, rejectionCm: 0, gstApplicable: false })
    const net = calculateTrade({ ...base, gstApplicable: false })
    expect(gross.amountExGstPaisa - net.amountExGstPaisa).toBe(amountForMeters(2000, 14550))
  })

  it('total with GST is always the sum of its parts', () => {
    for (let i = 1; i < 300; i++) {
      const r = calculateTrade({
        metersCm: i * 137,
        lShortCm: i % 7,
        rejectionCm: i % 5,
        ratePaisa: 1000 + i * 33,
        gstApplicable: true,
        gstRateBp: 500 + (i % 3) * 125
      })
      expect(r.amountIncGstPaisa).toBe(r.amountExGstPaisa + r.gstAmountPaisa)
    }
  })

  it('returns zero amount when net meters would be non-positive', () => {
    const r = calculateTrade({ ...base, lShortCm: 60000, rejectionCm: 40000, gstApplicable: true })
    expect(r.netMetersCm).toBe(0)
    expect(r.amountIncGstPaisa).toBe(0)
  })
})
