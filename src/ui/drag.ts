// What is being dragged out of a panel. The browser only tells the target once it is
// let go of, and the timeline shows where it would go before that.
export interface Dragged {
  /** already in the project */
  asset?: string
  file?: string
  name?: string
  kind?: 'music' | 'sfx' | 'video'
  dur?: number
}
export let dragged: Dragged | null = null
export const startDrag = (e: React.DragEvent, x: Dragged) => {
  dragged = x
  e.dataTransfer.setData('application/x-mycut', JSON.stringify(x))
  e.dataTransfer.effectAllowed = 'copy'
  window.addEventListener('dragend', () => (dragged = null), { once: true })
}
