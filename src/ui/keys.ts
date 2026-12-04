export const MAC = /Mac/.test(navigator.platform)
/** the same key as it is called on this computer */
export const keys = (s: string) => (MAC ? s : s.replace(/⇧/g, 'Shift+').replace(/⌘/g, 'Ctrl+').replace(/Shift\+Ctrl\+/g, 'Ctrl+Shift+'))
