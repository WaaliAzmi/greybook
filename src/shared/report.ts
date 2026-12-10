/**
 * A report is described once as a ReportDoc and rendered three ways:
 * on screen (React), as print/PDF HTML (reportHtml.ts) and as Excel (main/export/xlsx.ts).
 * Values stay in their stored units (paisa, cm, bp); formatting happens at render time.
 */
import { formatDate } from './dates'
import { formatAmount, formatBalance, formatMeters, formatPercent } from './money'

export type ColType =
  | 'text'
  | 'date'
  | 'int'
  /** centimeters */
  | 'meters'
  /** paisa */
  | 'money'
  /** basis points */
  | 'percent'
  /** signed paisa, shown as "x Dr" / "x Cr" */
  | 'balance'

export type CellValue = string | number | null

export interface ReportColumn {
  key: string
  header: string
  type: ColType
}

export interface ReportRow {
  cells: Record<string, CellValue>
  style?: 'bold' | 'muted'
  /** a short label shown beside a cell, by column key, e.g. { lot: 'Paid' } */
  tags?: Record<string, string>
}

/** A cell as plain text, with its tag after it ("101 · Paid"), for Excel. */
export function cellWithTag(type: ColType, value: CellValue, tag: string | undefined): string {
  const text = formatCell(type, value)
  return tag ? (text ? `${text} · ${tag}` : tag) : text
}

export interface ReportSection {
  heading?: string
  columns: ReportColumn[]
  rows: ReportRow[]
  totals?: ReportRow
  emptyText?: string
}

export interface ReportDoc {
  title: string
  subtitle?: string[]
  landscape: boolean
  sections: ReportSection[]
  /** render the first two sections next to each other */
  sideBySide?: boolean
  notes?: string[]
  /** suggested file name, without extension */
  fileName: string
}

/** Header info printed at the top of exported reports. */
export interface ReportHeader {
  businessName: string
  businessAddress: string
  businessPhone: string
  printedOn: string
}

export function isNumericType(t: ColType): boolean {
  return t === 'int' || t === 'meters' || t === 'money' || t === 'percent' || t === 'balance'
}

export function formatCell(type: ColType, value: CellValue): string {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'string') return type === 'date' ? formatDate(value) : value
  switch (type) {
    case 'money':
      return formatAmount(value)
    case 'meters':
      return formatMeters(value)
    case 'percent':
      return formatPercent(value)
    case 'balance':
      return formatBalance(value)
    case 'int':
      return String(value)
    default:
      return String(value)
  }
}

export const col = (key: string, header: string, type: ColType = 'text'): ReportColumn => ({ key, header, type })

export function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
}
