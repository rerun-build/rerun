import { setTimeout as sleep } from 'node:timers/promises'
import type { Frame } from 'patchright'
import { readMonth, type Day } from './dates.js'
import { elementInFrame, inFrame, type PageKit } from './page-kit.js'

const CLICK_TIMEOUT_MS = 3_000
const TURN_WAIT_MS = 1_200
const POLL_MS = 60
// Ten years, a month at a time.
const MAX_TURNS = 125

type Asked = { want: 'read' } | { want: 'button'; index: number } | { want: 'day'; day: number }
type Read = { headers: string[]; buttons: string[] }

// Runs in the page: finds the calendar in sight and answers what is asked of it. The one a field just opened
// goes before one the page always shows (`rerunSeen`, see page-steps.ts).
function calendarInPage(kit: PageKit, asked: Asked): Read | HTMLElement | null {
    const seen = (globalThis as { rerunSeen?: WeakSet<Element> }).rerunSeen
    const numbered = kit.innermost(kit.all('button,td,a,div,span,abbr,time,li,[role=gridcell]').filter(el => /^\d{1,2}$/.test((el.textContent ?? '').trim()) && kit.visible(el)))
    const fresh = numbered.filter(el => !seen?.has(el))
    const cells = fresh.length >= 28 ? fresh : numbered
    const first = cells.findIndex(el => el.textContent!.trim() === '1')
    if (cells.length < 28 || first < 0) return null
    let grid: Element | null = cells[first]!
    while (grid && cells.filter(cell => kit.holds(grid!, cell)).length < 28) grid = grid.parentElement
    if (!grid) return null
    const around: Element[] = []
    for (let at: Element | null = grid; at && at !== document.body && around.length < 5; at = at.parentElement) around.push(at)
    // The days of the month before and after sit in the same grid: this month runs from its own 1.
    if (asked.want === 'day') {
        const cell = cells[first + asked.day - 1]
        return cell?.textContent?.trim() === String(asked.day) ? cell : null
    }
    const buttons = kit.pressables().filter(el => kit.holds(around.at(-1)!, el) && !!(el.compareDocumentPosition(cells[0]!) & Node.DOCUMENT_POSITION_FOLLOWING) && !el.contains(cells[0]!) && !/\d/.test(kit.nameOf(el)))
    if (asked.want === 'button') return buttons[asked.index] ?? null
    return { headers: around.flatMap(el => [el.getAttribute('aria-label') ?? '', kit.textOf(el).replace(/\b\d{1,2}\b/g, ' ')]).filter(Boolean), buttons: buttons.map(kit.nameOf) }
}

async function readCalendar(frame: Frame, language: string): Promise<{ at: number; buttons: string[] } | null> {
    const read = (await inFrame(frame, calendarInPage, { want: 'read' } as Asked)) as Read | null
    const shown = read?.headers.map(header => readMonth(header, language)).find(month => month !== null)
    return read && shown ? { at: shown.year * 12 + shown.month, buttons: read.buttons } : null
}

export const calendarIsOpen = async (frame: Frame, language: string): Promise<boolean> => (await readCalendar(frame, language)) !== null

async function press(frame: Frame, asked: Asked): Promise<boolean> {
    const handle = await elementInFrame(frame, calendarInPage as (kit: PageKit, asked: Asked) => Element | null, asked)
    if (!handle) return false
    await handle.click({ timeout: CLICK_TIMEOUT_MS })
    return true
}

async function monthAfter(frame: Frame, language: string, before: number): Promise<number> {
    for (let waited = 0; waited < TURN_WAIT_MS; waited += POLL_MS) {
        const now = (await readCalendar(frame, language))?.at
        if (now !== undefined && now !== before) return now
        await sleep(POLL_MS)
    }
    return before
}

// Turns the pages of the calendar in sight up to the month, then picks the day. Which button turns them, and
// which way, is learnt from what each one does: their names change with the site and its language.
export async function pickDay(frame: Frame, language: string, { year, month, day }: Day): Promise<boolean> {
    const wanted = year * 12 + month
    const turns = new Map<number, number>()
    const tried = new Set<number>()
    for (let turn = 0; turn < MAX_TURNS; turn++) {
        const shown = await readCalendar(frame, language)
        if (!shown) return false
        const gap = wanted - shown.at
        if (gap === 0) return press(frame, { want: 'day', day })
        const way = Math.sign(gap)
        const untried = shown.buttons.map((_, index) => index).filter(index => !tried.has(index))
        const index = (Math.abs(gap) >= 12 ? turns.get(way * 12) : undefined) ?? turns.get(way) ?? (way > 0 ? untried.at(-1) : untried[0])
        if (index === undefined) return false
        tried.add(index)
        if (!(await press(frame, { want: 'button', index }))) return false
        const moved = (await monthAfter(frame, language, shown.at)) - shown.at
        if (moved !== 0) turns.set(moved, index)
    }
    return false
}
