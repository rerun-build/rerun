import { screenAppName } from '@rerun/contracts'

// One step of a coworker on a window of a linked computer, as the thread names it: what it did, in
// which app, or why it was refused. Read from the call and its answer (`remote_screen`).

export type ScreenStepKey =
    | 'look'
    | 'click'
    | 'clickOn'
    | 'doubleClick'
    | 'rightClick'
    | 'move'
    | 'drag'
    | 'type'
    | 'typing'
    | 'key'
    | 'scroll'
    | 'gaveBack'
    | 'takenBack'
    | 'stopped'
    | 'ended'
    | 'needsYes'
    | 'outsideWindow'
    | 'locked'
    | 'asleep'
    | 'paused'
    | 'offline'
    | 'screenRecordingOff'
    | 'accessibilityOff'
    | 'notShared'
    | 'refused'
    | 'notDone'

// The refusals that carry a second line saying what to do (`why.*`).
export type ScreenStepWhy = 'outsideWindow' | 'locked' | 'asleep' | 'paused' | 'offline' | 'screenRecordingOff' | 'notShared' | 'refused'

export type ScreenStepIcon = 'monitor' | 'pointer' | 'hand' | 'ban' | 'lock' | 'moon' | 'pause' | 'shield'

export type ScreenStepView = {
    key: ScreenStepKey
    values: Record<string, string>
    // The muted line after the label: the window, the text typed, the summary, or a refusal's key.
    detail: { text: string } | { why: ScreenStepWhy } | null
    icon: ScreenStepIcon
    status: 'running' | 'done' | 'error'
    capture: string | null
}

type Input = { computer?: unknown; action?: unknown; target?: unknown; text?: unknown; keys?: unknown; direction?: unknown; summary?: unknown }
type Output = { status?: unknown; reason?: unknown; message?: unknown; window?: { app?: unknown; title?: unknown }; capture?: unknown; summary?: unknown }

const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const short = (value: string, max = 60): string => (value.length > max ? `${value.slice(0, max).trimEnd()}…` : value)

const ACTION_KEYS: Record<string, ScreenStepKey> = { look: 'look', double_click: 'doubleClick', right_click: 'rightClick', move: 'move', drag: 'drag', type: 'type', key: 'key', scroll: 'scroll' }

const REFUSALS: Record<string, { key: ScreenStepWhy; icon: ScreenStepIcon }> = {
    outside_window: { key: 'outsideWindow', icon: 'ban' },
    locked: { key: 'locked', icon: 'lock' },
    asleep: { key: 'asleep', icon: 'moon' },
    paused: { key: 'paused', icon: 'pause' },
    offline: { key: 'offline', icon: 'monitor' },
    capability_off: { key: 'notShared', icon: 'shield' },
}

export function screenStepView(input: unknown, output: unknown, running: boolean): ScreenStepView {
    const call = (input ?? {}) as Input
    const answer = (output ?? {}) as Output
    const action = str(call.action)
    const window = { app: str(answer.window?.app), title: str(answer.window?.title) }
    const values = { computer: str(call.computer).replace(/^#/, '').toLowerCase() || 'computer', app: window.app ? screenAppName(window.app) : `#${str(call.computer).replace(/^#/, '').toLowerCase()}`, target: short(str(call.target), 40), keys: str(call.keys), direction: str(call.direction) || 'down', title: window.title }
    const base = { values, capture: null, status: 'done' as const }

    if (running) {
        const key: ScreenStepKey = action === 'type' ? 'typing' : (ACTION_KEYS[action] ?? (action.endsWith('click') ? 'click' : 'look'))
        return { ...base, key, detail: action === 'type' && call.text ? { text: short(str(call.text)) } : null, icon: action === 'look' ? 'monitor' : 'pointer', status: 'running' }
    }
    if (answer.status === 'gave_back') return { ...base, key: 'gaveBack', detail: str(answer.summary) ? { text: str(answer.summary) } : null, icon: 'monitor' }
    if (answer.status === 'ended') {
        const reason = str(answer.reason)
        if (reason === 'taken_back') return { ...base, key: 'takenBack', detail: null, icon: 'hand' }
        if (reason === 'stopped') return { ...base, key: 'stopped', detail: null, icon: 'hand' }
        return { ...base, key: 'ended', detail: null, icon: 'monitor' }
    }
    if (answer.status === 'needs_approval') return { ...base, key: 'needsYes', detail: null, icon: 'shield' }
    if (answer.status === 'refused') {
        const reason = str(answer.reason)
        // A call the coworker fixes, or a new stretch it carries on in: nothing was refused for good.
        if (reason === 'invalid' || reason === 'carry-on') return { ...base, key: 'notDone', detail: null, icon: 'pointer' }
        if (reason === 'permission') {
            const accessibility = /accessibility/i.test(str(answer.message))
            return { ...base, key: accessibility ? 'accessibilityOff' : 'screenRecordingOff', detail: { why: 'screenRecordingOff' }, icon: 'shield', status: 'error' }
        }
        const known = REFUSALS[reason] ?? { key: 'refused' as const, icon: 'ban' as const }
        return { ...base, key: known.key, detail: { why: known.key }, icon: known.icon, status: 'error' }
    }
    const key: ScreenStepKey = action === 'click' ? (values.target ? 'clickOn' : 'click') : (ACTION_KEYS[action] ?? 'look')
    const detail = action === 'type' && call.text ? { text: short(str(call.text)) } : window.title ? { text: window.title } : null
    return { ...base, key, detail, icon: action === 'look' ? 'monitor' : 'pointer', capture: typeof answer.capture === 'string' ? answer.capture : null }
}
