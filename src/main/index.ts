import { join } from 'node:path'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import { closeDb, openDb } from './db/connection'
import { registerIpc } from './ipc/handlers'

const isDev = !app.isPackaged

// Optional: keep the database (and Electron's caches) in a custom folder,
// e.g. for testing or to store data on another drive. Must be set before "ready".
if (process.env['GREYBOOK_DATA_DIR']) {
  app.setPath('userData', process.env['GREYBOOK_DATA_DIR'])
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1100,
    minHeight: 640,
    show: false,
    title: 'GreyBook',
    // packaged builds take the icon from the .exe (set by electron-builder); dev runs need it here
    icon: isDev ? join(app.getAppPath(), 'build', 'icon.png') : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    win.maximize()
    win.show()
  })

  // No navigation away from the app and no pop-up windows; external links open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !(isDev && url.startsWith(process.env['ELECTRON_RENDERER_URL'] ?? '\0'))) {
      e.preventDefault()
    }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.greybook.desktop')
    if (!isDev) Menu.setApplicationMenu(null)
    try {
      openDb()
    } catch (err) {
      dialog.showErrorBox('GreyBook could not open its database', err instanceof Error ? err.message : String(err))
      app.exit(1)
      return
    }
    registerIpc()
    createWindow()
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('before-quit', () => {
    closeDb()
  })
}
