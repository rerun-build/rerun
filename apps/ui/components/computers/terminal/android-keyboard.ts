const BACKSPACE = '\x7f'
const UNNAMED_KEY = 229
const COMPOSITION_EVENTS = ['compositionstart', 'compositionupdate', 'compositionend'] as const

// What to type to turn the text a shell already has into the one the keyboard now shows.
export function keystrokesBetween(before: string, after: string): string {
    const from = Array.from(before)
    const to = Array.from(after)
    let same = 0
    while (same < from.length && from[same] === to[same]) same++
    return BACKSPACE.repeat(from.length - same) + to.slice(same).join('').replace(/\n/g, '\r')
}

// An Android keyboard names no key: it edits the text field, a word at a time. xterm compares the field
// before and after a timeout, so two letters typed within it reach the shell doubled or not at all.
// Here each edit is read as it happens, before xterm sees it.
export function readAndroidKeyboard(parent: HTMLElement, field: HTMLTextAreaElement, type: (data: string) => void) {
    const listening = new AbortController()
    const options = { capture: true, signal: listening.signal }
    let known = field.value

    const hide = (event: Event) => event.stopPropagation()
    for (const name of COMPOSITION_EVENTS) parent.addEventListener(name, hide, options)
    parent.addEventListener('keydown', event => event.keyCode === UNNAMED_KEY && hide(event), options)
    parent.addEventListener('beforeinput', () => (known = field.value), options)
    parent.addEventListener(
        'input',
        event => {
            hide(event)
            const typed = keystrokesBetween(known, field.value)
            known = field.value
            if (typed) type(typed)
        },
        options,
    )

    return {
        // Once the line is sent, or changed by a key of the bar, the field no longer says what it holds.
        forget: () => {
            field.value = ''
            known = ''
        },
        stop: () => listening.abort(),
    }
}
