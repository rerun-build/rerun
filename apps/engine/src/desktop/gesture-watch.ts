import type { FieldKind, PageKit } from './page-kit.js'

// `asksSignIn`: the page shows a password or a code to type, so what is done there is still signing in.
export type Pressed = { type: 'press'; n: number; name: string; selector: string; popups: number[]; asksSignIn: boolean }
export type FieldSet = { type: 'field'; kind: FieldKind; name: string; selector: string; value: string; by?: number; popups: number[]; asksSignIn: boolean; card?: true; picked?: true; enter?: true }
export type Gesture = Pressed | { type: 'done'; n: number } | { type: 'opened'; n: number; popups: number[] } | FieldSet

// Set in the page once it is watched. `flush` tells what is typed in the field the person is still in;
// `restart` hands a page watched before to the recording that starts now.
export type WatchedWorld = { rerunWatch?: { flush: () => void; restart: (listener: (gestures: Gesture[]) => void) => void } }

// Runs in the page (see page-kit.ts): tells what a person does there, by the name of what they touch. A press
// is told as the finger goes down, before the page it sends away is gone, and confirmed as it goes up. What
// is typed in a password never leaves this function.
//
// The engine comes for each call in turn, and a page that leaves takes with it those still waiting: what is told
// at one moment (a field left for the button that sends the page away) goes in one call.
export function watchGestures(kit: PageKit, listener: (gestures: Gesture[]) => void): void {
    const world = globalThis as WatchedWorld
    if (world.rerunWatch) return world.rerunWatch.restart(listener)
    let hear = listener
    const telling: Gesture[] = []
    const send = () => {
        if (telling.length > 0) hear(telling.splice(0))
    }
    const notify = (gesture: Gesture) => {
        if (telling.push(gesture) === 1) queueMicrotask(send)
    }
    world.rerunWatch = {
        flush: () => {
            flushTyped()
            send()
        },
        restart: next => {
            send()
            hear = next
            typing = current = opener = null
            snapshot()
        },
    }

    const SETTLE_MS = [80, 400, 1000]
    const secrets = new WeakSet<Element>()
    const popupIds = new WeakMap<Element, number>()
    let known = new Map<Element, string>()
    let typing: Element | null = null
    let lastField: HTMLElement | null = null
    let presses = 0
    let popups = 0
    let current: { n: number; el: Element; step: boolean; overlays: Set<Element>; text: string } | null = null
    let opener: { el: Element; text: string; popups: number[] } | null = null

    const secret = (el: Element): boolean => {
        if (kit.isSecret(el)) secrets.add(el)
        return secrets.has(el)
    }
    const valueOf = (el: Element): string => (secret(el) ? '' : kit.valueOf(el))
    const idOf = (popup: Element): number => {
        const id = popupIds.get(popup) ?? ++popups
        popupIds.set(popup, id)
        return id
    }
    const asksSignIn = (): boolean => kit.fields().some(el => secret(el) && !kit.isCard(el))
    const popupsOf = (el: Element, field?: Element): number[] => kit.overlaysOf(el).filter(popup => !field || !kit.holds(popup, field)).map(idOf)
    const snapshot = () => (known = new Map(kit.fields().map(el => [el, valueOf(el)])))
    const openOverlays = () => new Set(kit.all('body *').filter(el => (el.matches('dialog,[popover],[role=dialog],[role=listbox],[role=menu],[role=grid]') || /absolute|fixed/.test(getComputedStyle(el).position)) && kit.visible(el)))

    function tellField(el: Element, extra: Partial<Pick<FieldSet, 'by' | 'popups' | 'picked' | 'enter'>> = {}) {
        known.set(el, valueOf(el))
        notify({ type: 'field', kind: secret(el) ? 'secret' : kit.kindOf(el), name: kit.nameOf(el), selector: kit.selectorOf(el), value: valueOf(el), popups: [], asksSignIn: asksSignIn(), ...(kit.isCard(el) ? { card: true as const } : {}), ...extra })
    }

    function flushTyped(enter?: true) {
        const el = typing
        typing = null
        if (el && (enter || secret(el) || valueOf(el) !== (known.get(el) ?? ''))) tellField(el, enter ? { enter } : {})
    }

    // What the last press changed: the field a calendar or a list fills, or the plain element that now reads
    // what was picked. A site may move other fields in turn; only the one the person was on is theirs.
    function tellPicked() {
        if (!current) return
        const { n, el, text } = current
        const changed = kit.fields().filter(field => field !== typing && !secret(field) && known.has(field) && known.get(field) !== valueOf(field))
        const mine = changed.length > 1 && lastField && changed.includes(lastField) ? [lastField] : changed
        for (const field of mine) tellField(field, { by: n, popups: popupsOf(el, field), ...(kit.same(valueOf(field), text) ? { picked: true as const } : {}) })
        for (const field of changed) known.set(field, valueOf(field))
        if (mine.length > 0 || !opener || !text || !document.contains(opener.el) || kit.same(opener.text, text) || !kit.same(kit.textOf(opener.el), text)) return
        const name = kit.labelBeside(opener.el) || opener.text
        notify({ type: 'field', kind: 'list', name, selector: kit.selectorOf(opener.el), value: text, by: n, popups: popupsOf(el, opener.el), asksSignIn: asksSignIn(), picked: true })
        opener = null
    }

    function tellOpened() {
        if (!current) return
        const { n, el, overlays, text } = current
        const fresh = [...openOverlays()].filter(popup => !overlays.has(popup)).map(idOf)
        if (fresh.length === 0) return
        opener = { el, text, popups: fresh }
        notify({ type: 'opened', n, popups: fresh })
    }

    function pressedElement(target: Element): Element {
        const pressable = kit.within(target, kit.PRESSABLE)
        if (pressable) return pressable
        let el = target
        for (let up = el.parentElement; up && getComputedStyle(up).cursor === 'pointer'; up = up.parentElement) el = up
        return el
    }

    function press(target: Element): void {
        flushTyped()
        tellPicked()
        snapshot()
        const n = ++presses
        const field = kit.within(target, kit.FIELD) ?? labelledBy(target)
        if (field) lastField = field
        const el = field ?? pressedElement(target)
        const clickable = !field && (!!kit.within(target, kit.PRESSABLE) || getComputedStyle(el).cursor === 'pointer' || kit.overlaysOf(el).length > 0)
        current = { n, el, step: clickable, overlays: openOverlays(), text: kit.textOf(el) }
        if (clickable) notify({ type: 'press', n, name: kit.nameOf(el), selector: kit.selectorOf(el), popups: popupsOf(el), asksSignIn: asksSignIn() })
    }

    function labelledBy(target: Element): HTMLElement | null {
        const label = kit.within(target, 'label') as HTMLLabelElement | null
        return label?.control && label.control.matches(kit.FIELD) ? label.control : null
    }

    function release() {
        if (!current) return
        const { n, step } = current
        if (step) notify({ type: 'done', n })
        for (const wait of SETTLE_MS) {
            setTimeout(() => {
                if (current?.n !== n) return
                tellPicked()
                tellOpened()
            }, wait)
        }
    }

    const targetOf = (event: Event): Element | null => {
        const target = event.composedPath()[0]
        return target instanceof Element ? target : null
    }
    const on = (type: string, handle: (target: Element, event: Event) => void) =>
        document.addEventListener(
            type,
            event => {
                const target = targetOf(event)
                if (event.isTrusted && target) handle(target, event)
            },
            true,
        )

    let enterAt = 0
    on('pointerdown', target => press(target))
    on('pointerup', release)
    on('click', (target, event) => {
        // A button pressed with the keyboard has no pointer; the click a form makes up when Enter sends it is not one.
        if ((event as MouseEvent).detail !== 0 || Date.now() - enterAt < 100 || kit.within(target, kit.FIELD) || labelledBy(target)) return
        press(target)
        release()
    })
    on('focusin', target => {
        const field = kit.within(target, kit.FIELD)
        if (field) lastField = field
        if (field && !known.has(field)) known.set(field, valueOf(field))
    })
    on('input', target => {
        const field = kit.within(target, kit.FIELD)
        if (field && !field.matches('select,input[type=checkbox],input[type=radio],input[type=file]')) typing = field
    })
    on('change', target => {
        if (target.matches('select,input[type=checkbox],input[type=radio]')) tellField(target)
    })
    on('focusout', target => {
        if (typing && kit.holds(typing, target)) flushTyped()
    })
    on('keydown', (target, event) => {
        const field = kit.within(target, kit.FIELD)
        if ((event as KeyboardEvent).key !== 'Enter' || (event as KeyboardEvent).isComposing || !field || !field.matches('input') || field.matches('[role=combobox]')) return
        enterAt = Date.now()
        typing = field
        flushTyped(true)
    })
    // Leaving by the keyboard or the address bar takes the focus out of no field.
    addEventListener('beforeunload', () => flushTyped())
    snapshot()
}
