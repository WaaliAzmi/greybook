import type { ApiInput, ApiMethod, ApiOutput, ApiResponse } from '@shared/ipc-contract'
import type { Platform } from './platform'

async function ipc<M extends ApiMethod>(method: M, input: ApiInput<M> | null): Promise<Awaited<ApiOutput<M>>> {
  const res = (await window.greybook.call(method, input)) as ApiResponse<Awaited<ApiOutput<M>>>
  if (!res.ok) throw new Error(res.error)
  return res.data
}

/** Electron: everything goes to the main process over the preload bridge. */
export const desktopPlatform: Platform = {
  kind: 'desktop',
  call: (method, input) => window.greybook.call(method, input),
  async exportReport(kind, doc) {
    if (kind === 'print') {
      await ipc('export.print', { doc })
      return null
    }
    const path = await ipc(kind === 'xlsx' ? 'export.xlsx' : 'export.pdf', { doc })
    return path ? { message: `Saved ${path}`, openPath: path } : null
  },
  openPath: (path) => ipc('system.openPath', { path }),
  changePassword: (currentPassword, newPassword) => ipc('auth.changePassword', { currentPassword, newPassword })
}
