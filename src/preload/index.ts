import { contextBridge, ipcRenderer } from 'electron'

// Only one narrow function is exposed: call(method, input) over the "api" channel.
// Kept free of imports from src/shared so the sandboxed preload bundle stays tiny.
contextBridge.exposeInMainWorld('greybook', {
  call: (method: string, input: unknown) => ipcRenderer.invoke('api', method, input)
})
