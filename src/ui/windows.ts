// A part of the editor can lie in a window of its own (a second monitor). It is still
// drawn and run from here, so what listens to the mouse has to ask which window it is in.

type Win = Window & typeof globalThis

const apart = new Set<Window>()
export const joined = (w: Window) => {
  apart.add(w)
  return () => void apart.delete(w)
}
export const winOf = (n: EventTarget | null | undefined): Win => ((n as Node | null)?.ownerDocument?.defaultView ?? window) as Win
/** the first match in any of the windows */
export function find<T extends Element>(sel: string): T | null {
  for (const w of [window, ...apart]) {
    const el = w.closed ? null : w.document.querySelector<T>(sel)
    if (el) return el
  }
  return null
}
/** leave the text field one was typing in */
export const leaveField = (n: EventTarget | null) => (winOf(n).document.activeElement as HTMLElement | null)?.blur?.()
/** type there next, also when it is in another window */
export function focusIn(sel: string, all = false) {
  const f = find<HTMLTextAreaElement>(sel)
  if (!f) return
  if (winOf(f) !== window || !document.hasFocus()) winOf(f).focus()
  f.focus()
  if (all) f.select()
}
