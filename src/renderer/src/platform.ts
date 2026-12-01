/**
 * The screens are written once and talk to their host through the Platform set at startup:
 * API calls, printing / exporting reports, and password changes.
 */
import type { ApiResponse } from '@shared/ipc-contract'
import type { ReportDoc } from '@shared/report'

export type ExportKind = 'print' | 'xlsx' | 'pdf'

export interface ExportResult {
  /** shown to the person after the export */
  message: string
  /** desktop: a saved file the "Open" button can open */
  openPath?: string
}

export interface Platform {
  kind: 'desktop' | 'web'
  /** one API call (the desktop app uses Electron IPC) */
  call(method: string, input: unknown): Promise<ApiResponse<unknown>>
  /** print a report, or save it as Excel / PDF; null when the person cancelled */
  exportReport(kind: ExportKind, doc: ReportDoc): Promise<ExportResult | null>
  /** open a saved file (desktop only) */
  openPath?(path: string): Promise<void>
  /** change the signed-in person's own password */
  changePassword(currentPassword: string, newPassword: string): Promise<void>
}

let current: Platform | null = null

export function setPlatform(p: Platform): void {
  current = p
}

export function getPlatform(): Platform {
  if (!current) throw new Error('Platform not set')
  return current
}
