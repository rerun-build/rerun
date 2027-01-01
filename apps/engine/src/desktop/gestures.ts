import type { TaughtStep } from '@rerun/contracts'
import type { FieldSet, Gesture, Pressed } from './gesture-watch.js'

// More typed fields than an email and a code before the password: that is the task, not a sign-in.
const MAX_SIGN_IN_FIELDS = 2

type Noted = { step: TaughtStep; popups: number[]; opened: number[]; press?: string }

export type GestureLog = {
    // `page` numbers the pages in the order they were watched.
    gesture: (page: number, gesture: Gesture) => void
    // The person went to this address themselves.
    opened: (url: string) => void
    // The page went elsewhere on its own, or for what was pressed on it. `lastPage`: the last one watched by then.
    sentAway: (lastPage: number) => void
    steps: () => TaughtStep[]
}

const siteName = (url: string): string => (URL.canParse(url) ? new URL(url).host.replace(/^www\./, '') : url)
const isFieldStep = ({ step }: Noted): boolean => step.kind !== 'open' && step.kind !== 'click'
const meet = (a: number[], b: number[]): boolean => a.some(id => b.includes(id))

// Turns what the page tells into the steps a person would list: a date picked in a calendar is the value of
// its field, not the six clicks it took.
export function createGestureLog(): GestureLog {
    const noted: Noted[] = []
    let pressing: { key: string; press: Pressed } | null = null
    let count = 0
    let signingIn = false
    let leftUpTo = 0

    const nextId = () => `s${++count}`
    const add = (step: TaughtStep, extra: Partial<Noted> = {}) => {
        if (signingIn) step.signIn = true
        noted.push({ step, popups: [], opened: [], ...extra })
    }

    function addPress() {
        if (!pressing) return
        const { key, press } = pressing
        pressing = null
        add({ id: nextId(), kind: 'click', target: press.name, selector: press.selector }, { popups: press.popups, press: key })
    }

    function dropPicking({ popups }: FieldSet) {
        while (noted.at(-1)?.step.kind === 'click' && meet(noted.at(-1)!.popups, popups)) noted.pop()
        if (noted.at(-1)?.step.kind === 'click' && meet(noted.at(-1)!.opened, popups)) noted.pop()
    }

    function startSignIn() {
        const from = noted.findLastIndex(({ step }) => step.kind === 'open') + 1
        const before = noted.slice(from)
        if (before.filter(({ step }) => step.kind === 'fill' || step.kind === 'choose').length > MAX_SIGN_IN_FIELDS) return
        for (const { step } of before) step.signIn = true
        signingIn = true
    }

    function stepOf(field: FieldSet): TaughtStep | null {
        const base = { id: nextId(), target: field.name, selector: field.selector }
        const enter = field.enter ? { enter: true as const } : {}
        if (field.kind === 'file') return null
        if (field.kind === 'secret') return { ...base, kind: 'secret', ...enter }
        if (field.kind === 'checkbox' || field.kind === 'radio') return { ...base, kind: 'check', checked: field.value === 'on' }
        if (field.kind === 'list' || field.picked) return { ...base, kind: 'choose', value: field.value }
        return { ...base, kind: 'fill', value: field.value, ...enter }
    }

    function setField(field: FieldSet) {
        if (field.by !== undefined) dropPicking(field)
        const step = stepOf(field)
        if (!step) return
        // The same field set again before anything else happened: only what it holds in the end counts.
        const earlier = noted.findLastIndex(item => 'selector' in item.step && item.step.selector === field.selector && item.step.target === field.name)
        if (earlier >= 0 && noted.slice(earlier).every(isFieldStep)) {
            step.id = noted[earlier]!.step.id
            noted.splice(earlier, 1)
        }
        if (step.kind === 'secret' && !field.card) startSignIn()
        add(step)
    }

    return {
        gesture: (page, gesture) => {
            if ('asksSignIn' in gesture && !gesture.asksSignIn) signingIn = false
            if (gesture.type === 'press') {
                pressing = { key: `${page}:${gesture.n}`, press: gesture }
                // Heard once its page had left: no finger coming up will be told of.
                if (page <= leftUpTo) addPress()
                return
            }
            if (gesture.type === 'done') {
                if (pressing?.key === `${page}:${gesture.n}`) addPress()
                return
            }
            if (gesture.type === 'opened') {
                const click = noted.findLast(item => item.press === `${page}:${gesture.n}`)
                click?.opened.push(...gesture.popups)
                return
            }
            setField(gesture)
        },
        opened: url => {
            pressing = null
            signingIn = false
            add({ id: nextId(), kind: 'open', target: siteName(url), url })
        },
        // The page left before the finger came up: that press is what sent it away.
        sentAway: lastPage => {
            leftUpTo = lastPage
            addPress()
        },
        steps: () => noted.map(({ step }) => ({ ...step })),
    }
}
