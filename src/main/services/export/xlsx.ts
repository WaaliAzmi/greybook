import ExcelJS from 'exceljs'
import type { ReportDoc, ReportHeader } from '@shared/report'
import { buildWorkbook } from '@shared/reportXlsx'

export async function writeXlsx(doc: ReportDoc, header: ReportHeader, paper: 'A4' | 'Legal', file: string): Promise<void> {
  await buildWorkbook(ExcelJS, doc, header, paper).xlsx.writeFile(file)
}
