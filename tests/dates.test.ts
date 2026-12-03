import { describe, expect, it } from 'vitest'
import { addDays, formatDate, parseDayFirst } from '@shared/dates'
import { formatCell } from '@shared/report'

describe('dates are shown as dd/mm/yyyy', () => {
  it('formats stored dates (and date-times) day first with slashes', () => {
    expect(formatDate('2026-11-05')).toBe('05/11/2026')
    expect(formatDate('2026-11-05 14:30:00')).toBe('05/11/2026')
    expect(formatDate(null)).toBe('')
    expect(formatCell('date', '2026-01-31')).toBe('31/01/2026')
  })
})

describe('typing a date', () => {
  it('reads day first, with any common separator or none', () => {
    expect(parseDayFirst('05/11/2026')).toBe('2026-11-05')
    expect(parseDayFirst('5/11/26')).toBe('2026-11-05')
    expect(parseDayFirst('5.11.2026')).toBe('2026-11-05')
    expect(parseDayFirst('05-11-2026')).toBe('2026-11-05')
    expect(parseDayFirst(' 05 11 2026 ')).toBe('2026-11-05')
    expect(parseDayFirst('05112026')).toBe('2026-11-05')
    expect(parseDayFirst('051126')).toBe('2026-11-05')
  })

  it('rejects incomplete or impossible dates', () => {
    for (const t of ['', '05/11', '05/11/202', '31/02/2026', '00/01/2026', '13/13/2026', '2026-11-05', 'abc']) {
      expect(parseDayFirst(t)).toBeNull()
    }
    expect(parseDayFirst('29/02/2028')).toBe('2028-02-29')
  })

  it('moves by days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})
