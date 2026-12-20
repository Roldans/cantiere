/**
 * Left offset (relative to the trigger's left edge) for a panel of `width` that wants its right edge on the trigger's
 * right edge, but must stay at least `margin` px inside both viewport edges wherever the trigger wrapped to.
 */
export function panelOffset(triggerLeft: number, triggerRight: number, width: number, viewport: number, margin = 8): number {
  const room = Math.max(viewport - 2 * margin, 0)
  const w = Math.min(width, room)
  const wanted = triggerRight - w
  const left = Math.min(Math.max(wanted, margin), Math.max(viewport - margin - w, margin))
  return left - triggerLeft
}
