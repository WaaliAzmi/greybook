import type { PreloadBridge } from '../shared/ipc-contract'

declare global {
  interface Window {
    greybook: PreloadBridge
  }
}

export {}
