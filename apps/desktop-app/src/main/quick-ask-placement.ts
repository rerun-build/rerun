// Where the Quick ask window stands, without Electron.

type Area = { x: number; y: number; width: number; height: number }
type Size = { width: number; height: number }

// The space a menu bar popover keeps from the bar and from the screen's edges.
const GAP = 6

// Opened from the keyboard: centred, in the top quarter of the screen.
export function centeredBounds(workArea: Area, size: Size): Area {
    return {
        x: Math.round(workArea.x + (workArea.width - size.width) / 2),
        y: Math.round(workArea.y + workArea.height / 4),
        width: size.width,
        height: size.height,
    }
}

// Opened from the menu bar icon: right under it, centred on it, never past the screen's edges.
export function boundsUnder(anchor: Area, workArea: Area, size: Size): Area {
    const left = workArea.x + GAP
    const right = workArea.x + workArea.width - size.width - GAP
    const centred = anchor.x + anchor.width / 2 - size.width / 2
    return {
        x: Math.round(Math.max(left, Math.min(centred, right))),
        y: Math.round(Math.max(anchor.y + anchor.height, workArea.y) + GAP),
        width: size.width,
        height: size.height,
    }
}
