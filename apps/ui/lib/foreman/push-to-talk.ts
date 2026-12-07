type KeyLike = Pick<KeyboardEvent, 'code' | 'repeat' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'>

/** Whether a key going down is Space pressed to talk: once, on its own, outside a composition. */
export function isTalkKey(event: KeyLike): boolean {
    if (event.code !== 'Space' || event.repeat || event.isComposing) return false
    return !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
}

const OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/**
 * On the board, outside anything that would take the key: a field would type the space, a button
 * would be pressed by it. It runs on every key of the page, so it reads the page last and only for
 * Space: the overlay scan walks the whole DOM, a long conversation included (RER-790).
 */
export function holdOnBoard(event: KeyboardEvent): boolean {
    if (!isTalkKey(event)) return false
    const focused = document.activeElement
    if (focused !== null && focused !== document.body && focused !== document.documentElement) return false
    return document.querySelector(OVERLAYS) === null
}
