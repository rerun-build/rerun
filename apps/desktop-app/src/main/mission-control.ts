import type { BrowserWindow } from 'electron'

// A window that floats over a Mac goes away while Mission Control is open, then comes back in its place:
// Chromium files any window without a parent as an ordinary one, which Mission Control would lay out.
//
// macOS takes the pointer out of the window right after hiding it, and a hidden page never acknowledges
// that event: every later one would queue behind it, and the page would stay deaf to the mouse for good.
// So the mouse is held back while the window is away, and the page hears the pointer left once it is back.
export function keepOutOfMissionControl(window: BrowserWindow): void {
    if (process.platform !== 'darwin') return
    window.setHiddenInMissionControl(true)
    const contents = window.webContents
    let away = false
    let pointerLeft = false
    window.on('hide', () => {
        away = true
    })
    window.on('show', () => {
        away = false
        if (!pointerLeft) return
        pointerLeft = false
        contents.sendInputEvent({ type: 'mouseLeave', x: -1, y: -1 })
    })
    contents.on('before-mouse-event', (event, mouse) => {
        if (!away) return
        event.preventDefault()
        if (mouse.type === 'mouseLeave') pointerLeft = true
    })
}
