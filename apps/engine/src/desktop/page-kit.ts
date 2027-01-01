import type { ElementHandle, Frame } from 'patchright'

export type FieldKind = 'text' | 'multiline' | 'date' | 'list' | 'checkbox' | 'radio' | 'file' | 'secret'
export type PageField = { name: string; kind: FieldKind; value: string; options?: string[]; readOnly?: true; disabled?: true; selector: string }
export type PageKit = ReturnType<typeof pageKit>

// How a page is read, from inside it. One copy serves the reading of its fields, the steps done on them and
// the recording of a person's gestures, so a field always goes by the same name. It is sent to the page as
// source: nothing in it may reach outside its own body.
function pageKit() {
    const TYPED = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),textarea,select,[contenteditable=""],[contenteditable=true],[role=textbox],[role=searchbox],[role=spinbutton]'
    const FIELD = `${TYPED},[role=combobox],[role=checkbox],[role=switch],[role=radio],button[aria-haspopup=listbox]`
    const PRESSABLE = 'button,a[href],summary,input[type=submit],input[type=button],input[type=reset],input[type=image],[role=button],[role=link],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=tab],[role=gridcell],[role=treeitem]'
    const OVERLAY = 'dialog,[popover],[role=dialog],[role=alertdialog],[role=listbox],[role=menu],[role=grid],[role=tree]'
    const SECRET_AUTOCOMPLETE = /password|one-time-code|^cc-/
    const CARD_NAME = /\b(cvc|cvv)\b|(card|carte).?(number|num)/i
    const SECURITY_CODE = /security.?code/i
    const SECRET_NAME = /pass(word|code|phrase)|mot ?de ?passe|contrase|passwort|\botp\b|one.?time.?(code|pass|pin)/i
    const PIN = /\bpin\b/i
    const MAX_NAME = 120
    const MAX_OPTIONS = 60

    const clean = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim()
    // Without the mark of a required field, nor the colon before it.
    function asName(text: string | null | undefined): string {
        const name = clean(text)
        let end = name.length
        while (end > 0 && '*: '.includes(name[end - 1]!)) end--
        return name.slice(0, Math.min(end, MAX_NAME))
    }
    const same = (a: string, b: string): boolean => asName(a).toLowerCase() === asName(b).toLowerCase()

    // Open shadow roots included: a site built on web components keeps its fields there.
    function all(selector: string, root: ParentNode = document): HTMLElement[] {
        const found = [...root.querySelectorAll<HTMLElement>(selector)]
        for (const host of root.querySelectorAll('*')) if (host.shadowRoot) found.push(...all(selector, host.shadowRoot))
        return found
    }
    const parentOf = (el: Element): Element | null => el.parentElement ?? (el.getRootNode() instanceof ShadowRoot ? (el.getRootNode() as ShadowRoot).host : null)
    function within(el: Element, selector: string): HTMLElement | null {
        for (let at: Element | null = el; at; at = parentOf(at)) if (at.matches(selector)) return at as HTMLElement
        return null
    }
    function holds(outer: Element, inner: Element): boolean {
        for (let at: Element | null = inner; at; at = parentOf(at)) if (at === outer) return true
        return false
    }

    function visible(el: Element): boolean {
        const box = el.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    }
    const labelsOf = (el: Element): HTMLElement[] => [...((el as HTMLInputElement).labels ?? [])]
    // A site often hides the real checkbox and draws its own over it.
    const usable = (el: Element): boolean => visible(el) || (el.matches('input[type=checkbox],input[type=radio],input[type=file]') && labelsOf(el).some(visible))

    // What an element says, without what is typed or listed in the fields it holds.
    function textOf(el: Element): string {
        if (!el.querySelector(FIELD)) return clean((el as HTMLElement).innerText ?? el.textContent)
        const copy = el.cloneNode(true) as Element
        for (const field of copy.querySelectorAll(FIELD)) field.remove()
        return clean(copy.textContent)
    }

    // The text a sighted person reads as the label: right before the field, on its line or above it.
    function labelBeside(el: Element): string {
        for (let at: Element | null = el, up = 0; at && up < 4 && !at.matches('form,fieldset,body,dialog,[role=dialog]'); at = at.parentElement, up++) {
            for (let before = at.previousSibling; before; before = before.previousSibling) {
                if (before instanceof Element && (before.matches(FIELD) || before.querySelector(FIELD))) return ''
                const text = before instanceof HTMLElement ? (visible(before) ? textOf(before) : '') : clean(before.textContent)
                if (text) return text.length <= 80 ? text : ''
            }
        }
        return ''
    }

    function referenced(el: Element, attribute: string): string {
        const root = el.getRootNode() as Document | ShadowRoot
        return clean((el.getAttribute(attribute) ?? '').split(/\s+/).map(id => (id ? (root.getElementById(id)?.textContent ?? '') : '')).join(' '))
    }

    function nameOf(el: Element): string {
        const given = referenced(el, 'aria-labelledby') || clean(el.getAttribute('aria-label')) || labelsOf(el).map(textOf).find(Boolean)
        if (given) return asName(given)
        if (el.matches(FIELD)) return asName(labelBeside(el) || el.getAttribute('placeholder') || el.getAttribute('aria-placeholder') || el.getAttribute('title') || (el.matches('[role=checkbox],[role=switch],[role=radio]') ? textOf(el) : '') || el.getAttribute('name'))
        if (el instanceof HTMLInputElement) return asName(el.value || el.alt || el.title)
        return asName(textOf(el) || el.getAttribute('title') || el.querySelector('img[alt]')?.getAttribute('alt') || el.querySelector('svg title')?.textContent)
    }

    function isSecret(el: Element): boolean {
        if (!el.matches('input,textarea')) return false
        const input = el as HTMLInputElement
        if (input.type === 'password' || SECRET_AUTOCOMPLETE.test(input.autocomplete)) return true
        if (/^(checkbox|radio|file|email)$/.test(input.type)) return false
        const names = namesOf(input)
        // Many things are called a pin: only one typed with digits is a code.
        return [SECRET_NAME, CARD_NAME, SECURITY_CODE].some(secret => secret.test(names)) || (PIN.test(names) && (/^(tel|number)$/.test(input.type) || input.inputMode === 'numeric'))
    }

    const namesOf = (input: HTMLInputElement): string => `${input.name} ${input.id} ${nameOf(input)}`
    const namesCard = (el: Element): boolean => el.matches('input') && (/^cc-/.test((el as HTMLInputElement).autocomplete) || CARD_NAME.test(namesOf(el as HTMLInputElement)))
    // A secret that pays, not one that signs in. A "security code" is either: beside a card, it is the card's.
    const isCard = (el: Element): boolean => namesCard(el) || (el.matches('input') && SECURITY_CODE.test(namesOf(el as HTMLInputElement)) && fields().some(namesCard))

    function kindOf(el: Element): FieldKind {
        if (isSecret(el)) return 'secret'
        if (el.matches('input[type=checkbox],[role=checkbox],[role=switch]')) return 'checkbox'
        if (el.matches('input[type=radio],[role=radio]')) return 'radio'
        if (el.matches('input[type=file]')) return 'file'
        if (el.matches('select,[role=combobox],[aria-haspopup=listbox]')) return 'list'
        if (el.matches('input[type=date],input[type=datetime-local],input[type=month],input[type=time],[aria-haspopup=grid]')) return 'date'
        if (el.matches('textarea,[contenteditable=""],[contenteditable=true],[aria-multiline=true]')) return 'multiline'
        return el.matches(TYPED) ? 'text' : 'list'
    }

    const isOn = (el: Element): boolean => (el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true')

    // Many lists keep their text box empty and draw what was picked next to it.
    function shownBeside(el: Element): string {
        for (let at = el.parentElement, up = 0; at && up < 3 && all(FIELD, at).length === 1; at = at.parentElement, up++) {
            const text = textOf(at)
            if (text) return same(text, nameOf(el)) ? '' : text
        }
        return ''
    }

    function valueOf(el: Element): string {
        if (isSecret(el)) return (el as HTMLInputElement).value ? 'filled' : ''
        const kind = kindOf(el)
        if (kind === 'checkbox' || kind === 'radio') return isOn(el) ? 'on' : 'off'
        if (el instanceof HTMLSelectElement) return clean([...el.selectedOptions].map(option => option.label).join(', '))
        if (el instanceof HTMLInputElement && !el.value && el.matches('[role=combobox]')) return shownBeside(el)
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value
        return kind === 'multiline' ? ((el as HTMLElement).innerText ?? '').replace(/\n$/, '') : clean((el as HTMLElement).innerText)
    }

    const isStable = (id: string): boolean => !!id && !/\d{3,}|[:.]|^[\da-f-]{16,}$/i.test(id)

    function selectorOf(el: Element): string {
        const unique = (selector: string): boolean => {
            const found = all(selector)
            return found.length === 1 && found[0] === el
        }
        const tag = el.tagName.toLowerCase()
        for (const selector of [isStable(el.id) ? `#${CSS.escape(el.id)}` : '', ...['data-testid', 'data-test', 'name', 'aria-label'].map(attribute => (el.getAttribute(attribute) ? `${tag}[${attribute}=${JSON.stringify(el.getAttribute(attribute))}]` : ''))]) if (selector && unique(selector)) return selector
        const path: string[] = []
        for (let at: Element | null = el; at && at !== document.documentElement; at = at.parentElement) {
            if (isStable(at.id)) {
                path.unshift(`#${CSS.escape(at.id)}`)
                break
            }
            const twins = at.parentElement ? [...at.parentElement.children].filter(child => child.tagName === at!.tagName) : [at]
            path.unshift(`${at.tagName.toLowerCase()}${twins.length > 1 ? `:nth-of-type(${twins.indexOf(at) + 1})` : ''}`)
        }
        return path.join(' > ')
    }

    // A field drawn inside another (the text box of a list) is the outer one.
    const fields = (): HTMLElement[] => all(FIELD).filter(el => usable(el) && !(parentOf(el) && within(parentOf(el)!, '[role=combobox]')))
    const pressables = (): HTMLElement[] => all(PRESSABLE).filter(visible)

    function optionsOf(el: Element): string[] | undefined {
        const options = el instanceof HTMLSelectElement ? [...el.options].map(option => option.label) : [...((el as HTMLInputElement).list?.options ?? [])].map(option => option.value)
        const named = options.map(clean).filter(Boolean)
        return named.length > 0 ? named.slice(0, MAX_OPTIONS) : undefined
    }

    function describe(el: Element): PageField {
        const input = el as HTMLInputElement
        return { name: nameOf(el), kind: kindOf(el), value: valueOf(el), options: optionsOf(el), readOnly: input.readOnly || undefined, disabled: input.disabled || el.getAttribute('aria-disabled') === 'true' || undefined, selector: selectorOf(el) } as PageField
    }

    // A list drawn with plain elements: something to press beside its label, holding its value.
    const drawnLists = (): HTMLElement[] =>
        all('div,span,button,li,td,p').filter(el => visible(el) && !el.querySelector(FIELD) && !within(el, FIELD) && getComputedStyle(el).cursor === 'pointer' && (!el.parentElement || getComputedStyle(el.parentElement).cursor !== 'pointer') && textOf(el).length <= MAX_NAME)

    // What floats over the page and holds this element: a calendar, a menu, a dialog. The nearest first.
    function overlaysOf(el: Element): Element[] {
        const found: Element[] = []
        for (let at: Element | null = el; at && at !== document.body; at = parentOf(at)) if (at.matches(OVERLAY) || /absolute|fixed/.test(getComputedStyle(at).position)) found.push(at)
        return found
    }

    const outermost = (found: HTMLElement[]): HTMLElement[] => found.filter(el => !found.some(other => other !== el && holds(other, el)))
    const innermost = (found: HTMLElement[]): HTMLElement[] => found.filter(el => !found.some(other => other !== el && holds(el, other)))

    function bySelector(selector: string): HTMLElement[] {
        try {
            return all(selector).filter(usable)
        } catch {
            return []
        }
    }

    // What a step names, by its exact name. The selector only tells two of the same name apart, or finds what
    // the page does not name: a field that was renamed is never taken for another.
    function find(target: string, selector: string | undefined, press: boolean): HTMLElement[] {
        if (!target) return selector ? bySelector(selector) : []
        let found = (press ? pressables() : fields()).filter(el => same(nameOf(el), target))
        if (found.length === 0) found = drawnLists().filter(el => same(press ? textOf(el) : labelBeside(el) || textOf(el), target))
        if (found.length === 0 && press) found = innermost(all('body *').filter(el => overlaysOf(el).length > 0 && visible(el) && same(textOf(el), target)))
        found = outermost(found)
        if (found.length < 2 || !selector) return found
        const told = bySelector(selector)
        const exact = found.filter(el => told.length === 1 && told[0] === el)
        return exact.length === 1 ? exact : found
    }

    return { FIELD, PRESSABLE, clean, asName, same, all, within, holds, visible, textOf, labelBeside, nameOf, isSecret, isCard, kindOf, isOn, valueOf, selectorOf, fields, pressables, describe, drawnLists, overlaysOf, innermost, find }
}

const KIT_SOURCE = pageKit.toString()

// `read` runs in the page beside the kit, in a world of its own the site's scripts cannot see. Both travel as
// source, and the runner of the dev engine (esbuild) names the functions it compiles through `__name`.
function inPageSource<Arg, Result>(read: (kit: PageKit, arg: Arg) => Result): (arg: Arg) => Result {
    return new Function('arg', `const __name = f => f; return (${read.toString()})((${KIT_SOURCE})(), arg)`) as (arg: Arg) => Result
}

export function inFrame<Arg, Result>(frame: Frame, read: (kit: PageKit, arg: Arg) => Result, arg: Arg): Promise<Result> {
    return frame.evaluate(inPageSource(read) as never, arg, { exposeFunctions: true }) as Promise<Result>
}

export function elementInFrame<Arg>(frame: Frame, find: (kit: PageKit, arg: Arg) => Element | null, arg: Arg) {
    return frame.evaluateHandle(inPageSource(find) as never, arg).then(handle => (handle as { asElement(): ElementHandle<HTMLElement> | null }).asElement())
}

export function onElement<Arg, Result>(handle: ElementHandle<HTMLElement>, read: (kit: PageKit, el: HTMLElement, arg: Arg) => Result, arg: Arg): Promise<Result> {
    const source = new Function('el', 'arg', `const __name = f => f; return (${read.toString()})((${KIT_SOURCE})(), el, arg)`)
    return handle.evaluate(source as never, arg) as Promise<Result>
}
