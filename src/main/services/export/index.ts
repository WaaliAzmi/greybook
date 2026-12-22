import { writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import type { ReportDoc, ReportHeader } from '@shared/report'
import { safeFileName } from '@shared/report'
import { renderReportHtml } from '@shared/reportHtml'
import { formatDate, today } from '@shared/dates'
import { getDb } from '../../db/connection'
import { getSettings } from '../../db/repos/settings'
import { writeXlsx } from './xlsx'

function headerAndPaper(): { header: ReportHeader; paper: 'A4' | 'Legal' } {
  const s = getSettings(getDb())
  const now = new Date()
  return {
    header: {
      businessName: s.businessName,
      businessAddress: s.businessAddress,
      businessPhone: s.businessPhone,
      businessNtn: s.businessNtn,
      printedOn: `${formatDate(today())} ${now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
    },
    paper: s.reportPaper
  }
}

async function askSavePath(win: BrowserWindow | null, doc: ReportDoc, ext: 'xlsx' | 'pdf'): Promise<string | null> {
  const opts = {
    title: ext === 'xlsx' ? 'Export to Excel' : 'Export to PDF',
    defaultPath: join(app.getPath('documents'), `${safeFileName(doc.fileName)}.${ext}`),
    filters: [ext === 'xlsx' ? { name: 'Excel workbook', extensions: ['xlsx'] } : { name: 'PDF', extensions: ['pdf'] }]
  }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  return res.canceled || !res.filePath ? null : res.filePath
}

/** Load the report HTML in a hidden window (from a temp file, so big reports are fine). */
async function withReportWindow<T>(doc: ReportDoc, fn: (w: BrowserWindow, paper: 'A4' | 'Legal') => Promise<T>): Promise<T> {
  const { header, paper } = headerAndPaper()
  const html = renderReportHtml(doc, header, paper)
  const tmp = join(app.getPath('temp'), `greybook-report-${process.pid}-${Date.now()}.html`)
  writeFileSync(tmp, html, 'utf8')
  const w = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false }
  })
  try {
    await w.loadFile(tmp)
    return await fn(w, paper)
  } finally {
    if (!w.isDestroyed()) w.destroy()
    try {
      rmSync(tmp)
    } catch {
      /* ignore */
    }
  }
}

export async function exportXlsx(win: BrowserWindow | null, doc: ReportDoc): Promise<string | null> {
  const file = await askSavePath(win, doc, 'xlsx')
  if (!file) return null
  const { header, paper } = headerAndPaper()
  await writeXlsx(doc, header, paper, file)
  return file
}

export async function exportPdf(win: BrowserWindow | null, doc: ReportDoc): Promise<string | null> {
  const file = await askSavePath(win, doc, 'pdf')
  if (!file) return null
  await withReportWindow(doc, async (w, paper) => {
    const pdf = await w.webContents.printToPDF({
      landscape: doc.landscape,
      pageSize: paper,
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="font-size:7pt;width:100%;text-align:center;color:#666;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
      margins: { top: 0.3, bottom: 0.45, left: 0.3, right: 0.3 }
    })
    writeFileSync(file, pdf)
  })
  return file
}

export async function printReport(doc: ReportDoc): Promise<void> {
  await withReportWindow(
    doc,
    (w, paper) =>
      new Promise<void>((resolve, reject) => {
        w.webContents.print(
          { silent: false, printBackground: true, landscape: doc.landscape, pageSize: paper },
          (success, reason) => {
            // "cancelled" is a normal outcome when the user closes the print dialog
            if (success || /cancel/i.test(reason)) resolve()
            else reject(new Error(`Printing failed: ${reason}`))
          }
        )
      })
  )
}
