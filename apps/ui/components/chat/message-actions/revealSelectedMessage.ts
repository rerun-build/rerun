function scrollAreaOf(element: HTMLElement): HTMLElement | null {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
    }
    return null
}

// Scrolling to a message taller than the chat moves nothing, and the bar opens out of sight under its
// end: when that end is on screen, the bar is what scrolls into view. Read from further up, it stays put.
export function revealSelectedMessage(row: HTMLElement) {
    const bar = row.querySelector<HTMLElement>('[data-message-bar]')
    const area = scrollAreaOf(row)
    const target = bar && area && row.offsetHeight > area.clientHeight && isJustBelow(bar, area) ? bar : row
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

function isJustBelow(bar: HTMLElement, area: HTMLElement): boolean {
    const { top, bottom, height } = bar.getBoundingClientRect()
    const edge = area.getBoundingClientRect().bottom
    return bottom > edge && top < edge + height
}
