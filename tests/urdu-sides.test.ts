import { afterEach, describe, expect, it } from 'vitest'
import { formatBalance, setUrduSides, sideText } from '../src/shared/money'
import { formatCell, type ReportDoc } from '../src/shared/report'
import { renderReportHtml } from '../src/shared/reportHtml'

const header = { businessName: 'Demo Traders', businessAddress: '', businessPhone: '', businessNtn: '', printedOn: '23/12/2026' }
const doc: ReportDoc = {
  title: 'Party Ledger',
  landscape: false,
  fileName: 'ledger',
  sections: [{ columns: [{ key: 'b', header: 'Balance', type: 'balance' }], rows: [{ cells: { b: 1250000 } }, { cells: { b: -80000 } }] }]
}

describe('Dr / Cr in Urdu', () => {
  afterEach(() => setUrduSides(false))

  it('keeps Dr / Cr unless the person turned Urdu on', () => {
    expect(formatBalance(1250000)).toBe('12,500.00 Dr')
    setUrduSides(true)
    expect(formatBalance(1250000)).toBe('12,500.00 قابل وصول')
    expect(formatBalance(-80000)).toBe('800.00 قابلِ ادائیگی')
    expect(formatBalance(0)).toBe('0.00')
    expect(sideText('Cr')).toBe('قابلِ ادائیگی')
    expect(formatCell('balance', -80000)).toBe('800.00 قابلِ ادائیگی')
  })

  it('an explicit choice wins over the screen setting', () => {
    setUrduSides(true)
    expect(formatBalance(1250000, false)).toBe('12,500.00 Dr')
    setUrduSides(false)
    expect(formatCell('balance', 1250000, true)).toBe('12,500.00 قابل وصول')
  })

  it('prints follow the report, not the process', () => {
    setUrduSides(true)
    const plain = renderReportHtml(doc, header, 'A4')
    expect(plain).toContain('12,500.00 Dr')
    expect(plain).not.toContain('قابل')
    setUrduSides(false)
    const urdu = renderReportHtml({ ...doc, urduSides: true }, header, 'A4')
    expect(urdu).toContain('12,500.00 قابل وصول')
    expect(urdu).toContain('800.00 قابلِ ادائیگی')
  })
})
