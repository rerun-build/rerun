// The layer every floating window is drawn in, links and files alike, so they pass in front of one another.
export const FLOATING_LAYER_ID = 'floating-windows'

// Each window, folded or not, sits this far from the one opened before it: down a phone, where they start
// from the top, up and to the side elsewhere.
const CASCADE_STEP = 32

export function cascadeOffset(slot: number, narrow: boolean): { x: number; y: number } {
    return narrow ? { x: 0, y: slot * CASCADE_STEP } : { x: slot * CASCADE_STEP, y: -slot * CASCADE_STEP }
}
