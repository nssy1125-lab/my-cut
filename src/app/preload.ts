import { contextBridge, webUtils } from 'electron'

// the only thing the page gets from the app: where a dropped file is on disk
contextBridge.exposeInMainWorld('mycutApp', { pathOf: (f: File) => webUtils.getPathForFile(f) })
