import { describe, expect, it } from 'vitest'
import { baseGstRate, effectiveGstRate } from '@shared/gst'

describe('baseGstRate', () => {
  it('new entry uses the Settings rate', () => {
    expect(baseGstRate(null, 500)).toBe(500)
    expect(baseGstRate(null, 1800)).toBe(1800)
  })
  it('saved entry with GST keeps its saved rate even after Settings changes', () => {
    expect(baseGstRate({ gstApplicable: true, gstRateBp: 500 }, 1800)).toBe(500)
  })
  it('saved entry that had no GST picks up the current Settings rate if GST is turned on', () => {
    expect(baseGstRate({ gstApplicable: false, gstRateBp: 0 }, 1800)).toBe(1800)
  })
})

describe('effectiveGstRate', () => {
  it('without override uses the base rate, whatever is typed', () => {
    expect(effectiveGstRate(500, false, 1200)).toBe(500)
    expect(effectiveGstRate(500, false, null)).toBe(500)
  })
  it('with override uses the typed rate', () => {
    expect(effectiveGstRate(500, true, 1200)).toBe(1200)
    expect(effectiveGstRate(500, true, 0)).toBe(0)
  })
  it('an invalid override is rejected (null)', () => {
    expect(effectiveGstRate(500, true, null)).toBeNull()
    expect(effectiveGstRate(500, true, 10001)).toBeNull()
  })
})
