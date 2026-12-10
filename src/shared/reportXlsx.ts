/**
 * Builds a report's Excel workbook. The caller passes in the ExcelJS module it loaded and decides
 * what to do with the workbook (the desktop app saves it to a file).
 */
import type ExcelJS from 'exceljs'
import type { ReportDoc, ReportHeader, ReportRow, ReportSection, ColType, CellValue } from './report'
import { cellWithTag, formatCell, isNumericType } from './report'

const NUM_FMT: Partial<Record<ColType, string>> = {
  money: '#,##0.00',
  meters: '#,##0.00',
  percent: '0.00',
  int: '0',
  balance: '#,##0.00 "Dr";#,##0.00 "Cr";0.00'
}

/** Numbers go in as real numbers (in rupees / meters) so Excel can sum them. */
function cellValue(type: ColType, v: CellValue): string | number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'string') return type === 'date' ? formatCell('date', v) : v
  switch (type) {
    case 'money':
    case 'meters':
    case 'percent':
    case 'balance':
      return v / 100
    default:
      return v
  }
}

const thin = { style: 'thin' as const, color: { argb: 'FF999999' } }
const border = { top: thin, left: thin, bottom: thin, right: thin }

/** Writes one section starting at (row, col). Returns the next free row and the width used. */
function writeSection(ws: ExcelJS.Worksheet, s: ReportSection, startRow: number, startCol: number): number {
  let r = startRow
  if (s.heading) {
    const c = ws.getCell(r, startCol)
    c.value = s.heading
    c.font = { bold: true, size: 11 }
    r++
  }
  s.columns.forEach((col, i) => {
    const c = ws.getCell(r, startCol + i)
    c.value = col.header
    c.font = { bold: true }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8E8E8' } }
    c.border = border
    c.alignment = { horizontal: isNumericType(col.type) ? 'right' : 'left' }
  })
  r++
  const writeRow = (row: ReportRow, bold: boolean): void => {
    s.columns.forEach((col, i) => {
      const c = ws.getCell(r, startCol + i)
      const tag = row.tags?.[col.key]
      // a tagged cell ("101 · Paid") goes in as text
      c.value = tag ? cellWithTag(col.type, row.cells[col.key] ?? null, tag) : cellValue(col.type, row.cells[col.key] ?? null)
      const fmt = NUM_FMT[col.type]
      if (fmt && typeof c.value === 'number') c.numFmt = fmt
      c.border = border
      if (bold || row.style === 'bold') c.font = { bold: true }
      if (row.style === 'muted') c.font = { italic: true, color: { argb: 'FF555555' } }
      if (isNumericType(col.type)) c.alignment = { horizontal: 'right' }
    })
    r++
  }
  if (s.rows.length === 0) {
    ws.getCell(r, startCol).value = s.emptyText ?? 'No records'
    r++
  }
  s.rows.forEach((row) => writeRow(row, false))
  if (s.totals) writeRow(s.totals, true)

  // widths: longest formatted value per column
  s.columns.forEach((col, i) => {
    const values = [col.header, ...s.rows.map((row) => cellWithTag(col.type, row.cells[col.key] ?? null, row.tags?.[col.key]))]
    if (s.totals) values.push(formatCell(col.type, s.totals.cells[col.key] ?? null))
    const want = Math.min(48, Math.max(8, ...values.map((v) => v.length + 2)))
    const column = ws.getColumn(startCol + i)
    column.width = Math.max(column.width ?? 0, want)
  })
  return r + 1
}

export function buildWorkbook(
  Excel: typeof ExcelJS,
  doc: ReportDoc,
  header: ReportHeader,
  paper: 'A4' | 'Legal'
): ExcelJS.Workbook {
  const wb = new Excel.Workbook()
  wb.creator = 'GreyBook'
  wb.created = new Date()
  const ws = wb.addWorksheet(doc.title.slice(0, 31).replace(/[\\/?*[\]:]/g, '-'), {
    pageSetup: {
      orientation: doc.landscape ? 'landscape' : 'portrait',
      paperSize: paper === 'Legal' ? 5 : 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
    }
  })

  let r = 1
  ws.getCell(r, 1).value = header.businessName || 'GreyBook'
  ws.getCell(r, 1).font = { bold: true, size: 14 }
  r++
  const biz = [header.businessAddress, header.businessPhone].filter(Boolean).join('  |  ')
  if (biz) ws.getCell(r++, 1).value = biz
  ws.getCell(r, 1).value = doc.title
  ws.getCell(r, 1).font = { bold: true, size: 12 }
  r++
  for (const s of doc.subtitle ?? []) ws.getCell(r++, 1).value = s
  r++

  if (doc.sideBySide && doc.sections.length >= 2) {
    const [a, b, ...rest] = doc.sections as [ReportSection, ReportSection, ...ReportSection[]]
    const endA = writeSection(ws, a, r, 1)
    const endB = writeSection(ws, b, r, a.columns.length + 2)
    r = Math.max(endA, endB)
    for (const s of rest) r = writeSection(ws, s, r, 1)
  } else {
    for (const s of doc.sections) r = writeSection(ws, s, r, 1)
  }
  for (const n of doc.notes ?? []) ws.getCell(r++, 1).value = n
  ws.getCell(r + 1, 1).value = `Printed on ${header.printedOn}`
  ws.getCell(r + 1, 1).font = { italic: true, color: { argb: 'FF666666' } }

  return wb
}
