/** 1.3.2: downloads are named for what they are, whose they are and the dates they cover. */
import { describe, expect, it } from 'vitest'
import { formatLongDate } from '../src/shared/dates'
import { fileAsOf, fileDates, fileName, registerDoc } from '../src/renderer/src/pages/reports/docs'
import { cashBookDoc } from '../src/renderer/src/pages/reports/statementDocs'

describe('file names', () => {
  it('reads dates as words and joins the parts with " - "', () => {
    expect(formatLongDate('2026-12-01')).toBe('01 Dec 2026')
    expect(fileDates('2026-12-01', '2026-12-31')).toBe('01 Dec 2026 to 31 Dec 2026')
    expect(fileDates('2026-12-01', null)).toBe('from 01 Dec 2026')
    expect(fileDates(null, '2026-12-31')).toBe('up to 31 Dec 2026')
    expect(fileDates(null, undefined)).toBe('all dates')
    expect(fileAsOf('2026-12-17')).toBe('as of 17 Dec 2026')
    expect(fileName('Outstanding', null, '', false, fileAsOf('2026-12-17'))).toBe('Outstanding - as of 17 Dec 2026')
  })

  it('names a register by its party, and every party when none is picked', () => {
    expect(registerDoc('purchase', [], '2026-12-01', '2026-12-31', [], { party: 'Al-Noor Mills' }).fileName).toBe(
      'Purchase Register - Al-Noor Mills - 01 Dec 2026 to 31 Dec 2026'
    )
    expect(registerDoc('sale', [], null, null, [], { party: null, lot: '12', quality: 'Q1' }).fileName).toBe(
      'Sales Register - All customers - Lot 12 - Q1 - all dates'
    )
    expect(
      cashBookDoc({ from: '2026-12-01', to: null, book: 'cash', openingPaisa: 0, rows: [], totalInPaisa: 0, totalOutPaisa: 0, closingPaisa: 0 })
        .fileName
    ).toBe('Cash and Bank Book - Cash - from 01 Dec 2026')
  })
})
