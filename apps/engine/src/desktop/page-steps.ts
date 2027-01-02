import { setTimeout as sleep } from 'node:timers/promises'
import type { BrowserContext, ElementHandle, Frame, Page } from 'patchright'
import { errorMessage, siteAllows, type PageStepOutcome, type PageStepProblem, type PageStepsResult, type PageStopCause } from '@rerun/contracts'
import { calendarIsOpen, pickDay } from './calendar.js'
import { isoDay, readDay, sameDay } from './dates.js'
import { flat, holdsValue } from './held-value.js'
import { elementInFrame, inFrame, onElement, type PageField } from './page-kit.js'

const ACTION_TIMEOUT_MS = 5_000
const LOAD_TIMEOUT_MS = 15_000
const OPEN_TIMEOUT_MS = 30_000
const RENDER_SETTLE_MS = 5_000
const SETTLE_MS = 300
const POLL_MS = 150
const PICK_WAIT_MS = 4_000
const TYPE_TO_FILTER_AFTER_MS = 900
const READ_BACK_MS = 1_500
const KEY_DELAY_MS = 15
const MAX_NAMES = 15
const MAX_BUTTONS = 60

// `secret` holds what to type: its outcome never does. `onlyAt`: the one site it may be typed on. `enter`: the key pressed once the field is filled.
export type PageStep = { target: string; selector?: string } & ({ kind: 'open'; url: string } | { kind: 'click' } | { kind: 'fill'; value: string; enter?: boolean } | { kind: 'choose'; value: string } | { kind: 'check'; checked: boolean } | { kind: 'secret'; value: string; onlyAt?: string })

// Something the page does not let the step do: said to whoever asked, never retried another way.
export class StepRefusal extends Error {
    constructor(
        message: string,
        readonly problem: PageStepProblem = 'blocked',
    ) {
        super(message)
    }
}

type Place = { page: Page; frame: Frame; handle: ElementHandle<HTMLElement>; target: string }
type Field = PageField & { connected: boolean; native: string | null; placeholder: string; editable: boolean }

// The tab in front, the only one of a window that is drawn.
export async function shownPage(context: BrowserContext): Promise<Page> {
    const pages = context.pages()
    for (const page of [...pages].reverse()) {
        const shown = await page.evaluate(() => document.visibilityState === 'visible').catch(() => false)
        if (shown) return page
    }
    return pages.at(-1) ?? (await context.newPage())
}

export const openUrl = (page: Page, url: string) => page.goto(url, { waitUntil: 'domcontentloaded', timeout: OPEN_TIMEOUT_MS })

// A page that never goes quiet is acted on as it stands.
export const letRender = (page: Page): Promise<void> => page.waitForLoadState('networkidle', { timeout: RENDER_SETTLE_MS }).catch(() => {})

// The library explains what went wrong over many lines: the first one says it.
export const errorLine = (err: unknown): string => errorMessage(err).split('\n')[0]!

export type PageFields = { page: { url: string; title: string }; fields: Array<Omit<PageField, 'selector'> & { selector?: string }>; buttons: string[] }

export async function readFields(page: Page): Promise<PageFields> {
    const read = await Promise.all(
        page.frames().map(frame =>
            inFrame(
                frame,
                kit => {
                    const fields = kit.fields()
                    const drawn = fields.length === 0 ? [] : kit.drawnLists().filter(el => !kit.within(el, kit.PRESSABLE) && !!kit.labelBeside(el))
                    return { fields: [...fields.map(kit.describe), ...drawn.map(el => ({ name: kit.asName(kit.labelBeside(el)), kind: 'list' as const, value: kit.textOf(el), selector: kit.selectorOf(el) }))], buttons: kit.pressables().map(kit.nameOf).filter(Boolean) }
                },
                null,
            ).catch(() => ({ fields: [] as PageField[], buttons: [] as string[] })),
        ),
    )
    const fields = read.flatMap(frame => frame.fields)
    const names = fields.map(field => flat(field.name))
    const twice = (name: string) => names.filter(other => other === flat(name)).length > 1
    return {
        page: { url: page.url(), title: await page.title().catch(() => '') },
        fields: fields.map(({ selector, ...field }) => (field.name && !twice(field.name) ? field : { ...field, selector })),
        buttons: [...new Set(read.flatMap(frame => frame.buttons))].slice(0, MAX_BUTTONS),
    }
}

const quoted = (names: string[]): string => names.map(name => `"${name}"`).join(', ')

async function missing(page: Page, target: string, press: boolean): Promise<StepRefusal> {
    const { fields, buttons } = await readFields(page)
    const names = [...new Set((press ? buttons : fields.map(field => field.name)).filter(Boolean))]
    const words = flat(target).split(' ').filter(word => word.length > 2)
    const near = names.filter(name => words.some(word => flat(name).includes(word)))
    const shown = (near.length > 0 ? near : names).slice(0, MAX_NAMES)
    return new StepRefusal(`${press ? 'Nothing to click' : 'No field'} named "${target}" on this page.${shown.length > 0 ? ` It has ${quoted(shown)}.` : ''}`, 'missing')
}

async function locate(page: Page, step: { target: string; selector?: string }, press: boolean, patienceMs: number): Promise<Place> {
    const wanted = { target: step.target, selector: step.selector, press }
    const deadline = Date.now() + patienceMs
    for (;;) {
        const found: Array<{ frame: Frame; selector: string }> = []
        for (const frame of page.frames()) {
            const selectors = await inFrame(frame, (kit, { target, selector, press }) => kit.find(target, selector, press).map(kit.selectorOf), wanted).catch((): string[] => [])
            found.push(...selectors.map(selector => ({ frame, selector })))
        }
        if (found.length === 1) {
            const { frame } = found[0]!
            const handle = await elementInFrame(frame, (kit, { target, selector, press }) => kit.find(target, selector, press)[0] ?? null, wanted).catch(() => null)
            if (handle) return { page, frame, handle, target: step.target || step.selector || '' }
        }
        if (Date.now() >= deadline) {
            if (found.length < 2) throw await missing(page, step.target || step.selector || '', press)
            throw new StepRefusal(`${found.length} ${press ? 'things to click' : 'fields'} are named "${step.target}": say which with selector, one of ${quoted(found.slice(0, MAX_NAMES).map(({ selector }) => selector))}.`, 'twice')
        }
        await sleep(POLL_MS)
    }
}

const look = (handle: ElementHandle<HTMLElement>): Promise<Field> =>
    onElement(
        handle,
        (kit, el): Field => ({
            ...kit.describe(el),
            value: kit.valueOf(el) || (el.matches(kit.FIELD) ? '' : kit.textOf(el)),
            connected: el.isConnected,
            native: el instanceof HTMLInputElement && /^(date|month|week|time|datetime-local)$/.test(el.type) ? el.type : el instanceof HTMLSelectElement ? 'select' : null,
            placeholder: el.getAttribute('placeholder') ?? '',
            editable: el.matches('input,textarea,[contenteditable=""],[contenteditable=true]') && !(el as HTMLInputElement).readOnly,
        }),
        null,
    )

const languageOf = (frame: Frame): Promise<string> => inFrame(frame, () => document.documentElement.lang || navigator.language || 'en', null)

// What is already in sight, so that what a click brings up is told from it.
const markSeen = (frame: Frame): Promise<void> =>
    inFrame(
        frame,
        kit => {
            ;(globalThis as { rerunSeen?: WeakSet<Element> }).rerunSeen = new WeakSet(kit.all('body *').filter(kit.visible))
        },
        null,
    )

async function typeOver({ page, handle }: Place, value: string): Promise<void> {
    await handle.click({ timeout: ACTION_TIMEOUT_MS })
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(value, { delay: KEY_DELAY_MS })
}

// Read where the field itself is, a frame included, right before the password goes in.
async function keepToSite({ frame, handle, target }: Place, site: string, password: string): Promise<void> {
    const url = frame.url()
    const { protocol, hostname } = URL.canParse(url) ? new URL(url) : { protocol: '', hostname: '' }
    if (protocol !== 'https:' || !siteAllows([site], hostname)) throw new StepRefusal(`"${target}" is not on https://${site}, the only site this password is typed on.`)
    const { hides, maxLength } = await onElement(handle, (_kit, el) => ({ hides: el.matches('input[type=password]'), maxLength: (el as HTMLInputElement).maxLength ?? -1 }), null)
    if (!hides) throw new StepRefusal(`"${target}" is not a password field that hides what is typed: this password does not go there.`)
    if (maxLength > 0 && password.length > maxLength) throw new StepRefusal(`"${target}" takes ${maxLength} characters at most, and this password has ${password.length}.`)
}

// `inPlace`: set on the field itself, never through the keyboard, whose focus the page may have moved.
async function typeInto(place: Place, value: string, { unseen = false, inPlace = false } = {}): Promise<string> {
    const { handle, target } = place
    const holds = async () => {
        const { kind, value: held } = await look(handle)
        return { held, right: kind === 'secret' ? held === 'filled' : holdsValue(held, value) }
    }
    await handle.fill(value, { timeout: ACTION_TIMEOUT_MS })
    let now = await holds()
    if (!now.right && !inPlace) {
        await typeOver(place, value)
        now = await holds()
    }
    if (!now.right) throw new StepRefusal(unseen ? `"${target}" did not take what was typed.` : `"${target}" holds "${now.held}" instead of "${value}".`)
    return now.held
}

async function chooseNative({ handle, target }: Place, value: string): Promise<string> {
    const labels = await onElement(handle, (kit, el) => [...(el as HTMLSelectElement).options].map(option => kit.clean(option.label)), null)
    const index = labels.findIndex(label => flat(label) === flat(value))
    if (index < 0) throw notOffered(target, value, labels)
    await handle.selectOption({ index }, { timeout: ACTION_TIMEOUT_MS })
    return labels[index]!
}

const notOffered = (target: string, value: string, offered: string[]): StepRefusal =>
    new StepRefusal(`"${target}" does not offer "${value}".${offered.length > 0 ? ` It offers ${quoted(offered.filter(Boolean).slice(0, MAX_NAMES))}.` : ''}`, 'notOffered')

const optionNamed = (frame: Frame, value: string) =>
    elementInFrame(
        frame,
        (kit, value) => {
            const seen = (globalThis as { rerunSeen?: WeakSet<Element> }).rerunSeen
            const named = kit.innermost(kit.all('body *').filter(el => !el.matches(kit.FIELD) && !seen?.has(el) && kit.visible(el) && kit.same(kit.textOf(el), value)))
            const options = [...new Set(named.map(el => kit.within(el, '[role=option],[role=menuitem],[role=menuitemradio],li') ?? el))]
            return options.length === 1 ? options[0]! : null
        },
        value,
    )

const optionsInSight = (frame: Frame): Promise<string[]> =>
    inFrame(
        frame,
        kit => {
            const seen = (globalThis as { rerunSeen?: WeakSet<Element> }).rerunSeen
            const fresh = kit.innermost(kit.all('body *').filter(el => !seen?.has(el) && kit.visible(el) && !!kit.textOf(el)))
            return [...new Set(fresh.map(kit.textOf))].slice(0, 40)
        },
        null,
    )

async function readBack(place: Place, right: (held: string) => boolean): Promise<string | null> {
    for (let waited = 0; ; waited += POLL_MS) {
        const field = await look(place.handle).catch(() => null)
        // A site may draw the field again once it is set.
        const current = field?.connected ? field : await locate(place.page, place, false, 0).then(again => look(again.handle)).catch(() => null)
        if (current && right(current.value)) return current.value
        if (waited >= READ_BACK_MS) return null
        await sleep(POLL_MS)
    }
}

// A list or a calendar drawn by the site: opened like a person does, then what is wanted is picked in what
// came up, by its exact text or its day.
async function pickFrom(place: Place, value: string, field: Field): Promise<string> {
    const { page, frame, handle, target } = place
    const language = await languageOf(frame)
    const day = readDay(value, language, field.placeholder)
    if (flat(field.value) === flat(value) || (day && sameDay(readDay(field.value, language, field.placeholder), day))) return field.value
    await markSeen(frame)
    await handle.click({ timeout: ACTION_TIMEOUT_MS })
    let typed = !field.editable
    for (let waited = 0; ; waited += POLL_MS) {
        if (day && (await calendarIsOpen(frame, language))) {
            if (!(await pickDay(frame, language, day))) throw new StepRefusal(`"${value}" could not be reached in the calendar of "${target}".`)
            break
        }
        const option = await optionNamed(frame, value)
        if (option) {
            await option.click({ timeout: ACTION_TIMEOUT_MS })
            break
        }
        if (waited >= PICK_WAIT_MS) {
            const offered = await optionsInSight(frame)
            await page.keyboard.press('Escape')
            throw notOffered(target, value, offered)
        }
        if (!typed && waited >= TYPE_TO_FILTER_AFTER_MS) {
            typed = true
            await page.keyboard.type(value, { delay: KEY_DELAY_MS })
        }
        await sleep(POLL_MS)
    }
    const held = await readBack(place, now => flat(now).includes(flat(value)) || (!!day && sameDay(readDay(now, language, field.placeholder), day)))
    if (held === null) throw new StepRefusal(`"${value}" was picked in "${target}", but the field does not show it.`)
    return held
}

async function setField(place: Place, step: Extract<PageStep, { value: string }>): Promise<string> {
    const { frame, handle, target } = place
    const field = await look(handle)
    if (field.disabled) throw new StepRefusal(`"${target}" is disabled on the page.`)
    if (step.kind === 'secret') {
        if (step.onlyAt) await keepToSite(place, step.onlyAt, step.value)
        return typeInto(place, step.value, { unseen: true, inPlace: !!step.onlyAt })
    }
    if (field.kind === 'secret') throw new StepRefusal(`"${target}" is a password or a code: it is only filled from a variable, with secret.`)
    if (field.kind === 'file') throw new StepRefusal(`"${target}" takes a file, which is not done here.`)
    if (field.kind === 'checkbox' || field.kind === 'radio') throw new StepRefusal(`"${target}" is checked or not: use check.`)
    if (field.native === 'select') return chooseNative(place, step.value)
    if (field.native === 'date') {
        const day = readDay(step.value, await languageOf(frame))
        if (!day) throw new StepRefusal(`"${step.value}" is not a date "${target}" can take.`)
        return typeInto(place, isoDay(day))
    }
    if (field.native) return typeInto(place, step.value)
    if (step.kind === 'choose' || field.kind === 'list' || field.readOnly || !field.editable) return pickFrom(place, step.value, field)
    return typeInto(place, step.value)
}

async function setChecked({ handle, target }: Place, checked: boolean): Promise<void> {
    const isOn = () => onElement(handle, (kit, el) => ({ on: kit.isOn(el), kind: kit.kindOf(el), hidden: !kit.visible(el) }), null)
    const { on, kind, hidden } = await isOn()
    if (kind !== 'checkbox' && kind !== 'radio') throw new StepRefusal(`"${target}" is not a box to check.`)
    if (on === checked) return
    if (kind === 'radio' && !checked) throw new StepRefusal(`"${target}" is one choice among others: check another one instead.`)
    if (hidden) await onElement(handle, (_kit, el) => (el as HTMLInputElement).labels?.[0]?.click(), null)
    else await handle.click({ timeout: ACTION_TIMEOUT_MS })
    for (let waited = 0; (await isOn()).on !== checked; waited += POLL_MS) {
        if (waited >= READ_BACK_MS) throw new StepRefusal(`"${target}" did not change when it was clicked.`)
        await sleep(POLL_MS)
    }
}

const sendsForm = (handle: ElementHandle<HTMLElement>): Promise<boolean> => onElement(handle, (_kit, el) => /^(submit|image)$/.test((el as HTMLButtonElement).type ?? '') && !!(el as HTMLButtonElement).form, null)

async function settle(page: Page): Promise<void> {
    await sleep(SETTLE_MS)
    await page.waitForLoadState('domcontentloaded', { timeout: LOAD_TIMEOUT_MS }).catch(() => {})
}

export const FORM_NOT_SENT = 'The form is filled in and not sent: check the values read back here, and that you may send it, then click this button in a call of its own.'

export type Stop = { reason: string; cause: PageStopCause }

export type RunSteps = {
    // Asked before each step: why to stop there, or null to go on.
    stopBefore: (page: Page, step: PageStep) => Promise<Stop | null>
    // Asked next: whether what the page shows makes this step needless.
    needless?: (page: Page, index: number) => Promise<boolean>
    patienceMs: number
    // A form filled in the same call is not sent by it: whoever asked reads the values back first.
    holdSubmit?: boolean
    onStep?: (outcomes: PageStepOutcome[]) => void
}

const outcomeOf = (step: PageStep, status: PageStepOutcome['status'], value?: string): PageStepOutcome => {
    if (step.kind === 'fill' || step.kind === 'choose') return { kind: step.kind, target: step.target, value: value ?? step.value, status }
    if (step.kind === 'check') return { kind: 'check', target: step.target, checked: step.checked, status }
    return { kind: step.kind, target: step.target, status }
}

async function open(page: Page, { url, target }: Extract<PageStep, { kind: 'open' }>): Promise<void> {
    await openUrl(page, url).catch(() => {
        throw new StepRefusal(`${target || url} did not open.`)
    })
    await letRender(page)
}

const reasonOf = (err: unknown, step: PageStep): string => {
    if (err instanceof StepRefusal) return err.message
    const message = errorLine(err)
    if (/timeout/i.test(message)) return `"${step.target}" could not be reached in time: something covers it, or it is not ready.`
    return step.kind === 'secret' ? `"${step.target}" could not be filled.` : message
}

// Does the steps in order in the tab in front and stops at the first one the page does not allow. A tab a
// click opens becomes the one the next steps are done in.
export async function runPageSteps(context: BrowserContext, steps: readonly PageStep[], { stopBefore, needless = async () => false, patienceMs, holdSubmit = false, onStep = () => {} }: RunSteps): Promise<PageStepsResult> {
    let page = await shownPage(context)
    const outcomes: PageStepOutcome[] = []
    const follow = (opened: Page) => (page = opened)
    context.on('page', follow)
    let filled = false
    let pressedSince = false
    const tell = (outcome: PageStepOutcome) => {
        outcomes.push(outcome)
        onStep(outcomes)
    }
    try {
        for (const [index, step] of steps.entries()) {
            if (page.isClosed()) page = await shownPage(context)
            const stop = await stopBefore(page, step)
            if (stop) return await answer('stopped', stop)
            try {
                if (await needless(page, index)) {
                    tell(outcomeOf(step, 'skipped'))
                    continue
                }
                let held: string | undefined
                if (step.kind === 'open') await open(page, step)
                else if (step.kind === 'click') {
                    const { handle } = await locate(page, step, true, patienceMs)
                    if (holdSubmit && filled && (await sendsForm(handle))) return await answer('stopped', { reason: FORM_NOT_SENT })
                    pressedSince = filled
                    await handle.click({ timeout: ACTION_TIMEOUT_MS })
                    await settle(page)
                } else {
                    const place = await locate(page, step, false, patienceMs)
                    if (step.kind === 'check') await setChecked(place, step.checked)
                    else held = await setField(place, step)
                    filled = true
                    if (step.kind === 'fill' && step.enter) {
                        pressedSince = true
                        await place.handle.press('Enter', { timeout: ACTION_TIMEOUT_MS })
                        await settle(page)
                    }
                }
                tell(outcomeOf(step, 'done', held))
            } catch (err) {
                tell({ ...outcomeOf(step, 'failed'), problem: err instanceof StepRefusal ? err.problem : 'blocked' })
                return await answer('stopped', { reason: reasonOf(err, step) })
            }
        }
        return await answer('done')
    } finally {
        context.off('page', follow)
    }

    async function answer(status: PageStepsResult['status'], why: Partial<Stop> = {}): Promise<PageStepsResult> {
        const title = await page.title().catch(() => '')
        return { status, steps: outcomes, page: { url: page.url(), title }, ...why, ...(status === 'stopped' && filled && !pressedSince ? { nothingSent: true as const } : {}) }
    }
}
