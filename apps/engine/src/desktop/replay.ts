import { setTimeout as sleep } from 'node:timers/promises'
import type { BrowserContext, Page } from 'patchright'
import { changingFields, hasValue, type PageStepOutcome, type PageStepsResult, type TaughtStep, type TaughtValues, type TaughtVersion } from '@rerun/contracts'
import type { AgentConfig } from '../agents/types.js'
import { outsideAllowedSites } from '../tools/builtin/browser.js'
import { offersTakeover } from '../tools/builtin/hitl.js'
import { assertOpenableUrl } from '../tools/url.js'
import { inFrame } from './page-kit.js'
import { StepRefusal, runPageSteps, shownPage, type PageStep, type RunSteps } from './page-steps.js'
import { refused, tabFor, type PageScreen } from './page-screen.js'

const PATIENCE_MS = 10_000
const POLL_MS = 250
// A page that is only passing through a sign-in is given this long to move on by itself.
const SIGNED_OUT_AFTER_MS = 1_500
const NOT_KEPT = 'This step types a password or a card number, which a task never keeps. The person does it on the screen.'

export const mayReplay = (config: AgentConfig): boolean => offersTakeover(config) && !config.readOnly

const signedOutOf = (page: Page): string => `The session expired: ${URL.canParse(page.url()) ? new URL(page.url()).hostname : 'the site'} asks to sign in again.`

// The steps with what they are given this time, or what is wrong with the values: none is made up, and none
// given for nothing passes unseen.
export function stepsWith(version: TaughtVersion, values: TaughtValues): { steps: TaughtStep[] } | { problem: string } {
    const fields = changingFields(version)
    const named = (name: string) => fields.find(({ field }) => field.trim().toLowerCase() === name.trim().toLowerCase())
    const given = new Map(Object.entries(values).map(([name, value]) => [named(name)?.id ?? name, value]))
    const expected = fields.map(({ field }) => `"${field}"`).join(', ')
    const unknown = Object.keys(values).filter(name => !named(name))
    if (unknown.length > 0) return { problem: `This task has no value named ${unknown.map(name => `"${name}"`).join(', ')}. ${expected ? `It takes ${expected}.` : 'It takes none.'}` }
    const missing = fields.filter(({ id }) => !given.has(id))
    if (missing.length > 0) return { problem: `Give a value for ${missing.map(({ field }) => `"${field}"`).join(', ')}.` }
    return { steps: version.steps.map(step => (hasValue(step) && given.has(step.id) ? { ...step, value: given.get(step.id)! } : step)) }
}

const pageStepOf = (step: TaughtStep): PageStep => (step.kind === 'secret' ? { kind: 'secret', target: step.target, selector: step.selector, value: '' } : step)

const anyFrame = async (page: Page, look: (frame: ReturnType<Page['frames']>[number]) => Promise<boolean>): Promise<boolean> => {
    const seen = await Promise.all(page.frames().map(frame => look(frame).catch(() => false)))
    return seen.includes(true)
}

const shows = (page: Page, { kind, target, selector }: TaughtStep): Promise<boolean> =>
    anyFrame(page, frame => inFrame(frame, (kit, wanted) => kit.find(wanted.target, wanted.selector, wanted.press).length > 0, { target, selector, press: kind === 'click' }))

// One password to type is a sign-in; two are an account being made, or a password being changed.
const asksPassword = (page: Page): Promise<boolean> => anyFrame(page, frame => inFrame(frame, kit => kit.all('input[type=password]').filter(kit.visible).length === 1, null))

const isSignInField = ({ signIn, kind }: TaughtStep): boolean => signIn === true && kind !== 'click' && kind !== 'open'

// Signing in was part of what the person showed. While the coworker is still signed in, those steps have
// nothing to act on: they are left out as soon as the page shows what comes after them. When the site asks
// for the password again, the task stops there, since it never holds one.
function leavingOutSignIn(steps: TaughtStep[]): NonNullable<RunSteps['needless']> {
    let leftOutUntil = 0
    return async (page, index) => {
        const step = steps[index]!
        if (!step.signIn) {
            if (step.kind === 'secret') throw new StepRefusal(NOT_KEPT, 'notKept')
            return false
        }
        if (index < leftOutUntil) return true
        const after = steps.findIndex((other, at) => at > index && !other.signIn)
        const next = steps[after]
        const leaveOut = () => {
            leftOutUntil = after < 0 ? steps.length : after
            return true
        }
        if (next?.kind === 'open') return leaveOut()
        for (let waited = 0; waited < PATIENCE_MS; waited += POLL_MS) {
            if (next && (await shows(page, next))) return leaveOut()
            if (waited >= SIGNED_OUT_AFTER_MS) {
                if ((await asksPassword(page)) || (isSignInField(step) && (await shows(page, step)))) throw new StepRefusal(signedOutOf(page), 'signedOut')
                if (!next) return leaveOut()
                if (step.kind === 'click' && (await shows(page, step))) return false
            }
            await sleep(POLL_MS)
        }
        return leaveOut()
    }
}

// A field that is not there because the site shows its sign-in instead.
async function whyMissing(context: BrowserContext, steps: TaughtStep[], result: PageStepsResult): Promise<PageStepsResult> {
    const last = result.steps.at(-1)
    if (result.status !== 'stopped' || last?.problem !== 'missing') return result
    const page = await shownPage(context)
    const signInFields = steps.filter(isSignInField)
    const asks = (await asksPassword(page)) || (await Promise.all(signInFields.map(step => shows(page, step)))).includes(true)
    return asks ? { ...result, steps: [...result.steps.slice(0, -1), { ...last, problem: 'signedOut' }], reason: signedOutOf(page) } : result
}

export async function replaySteps(context: BrowserContext, steps: TaughtStep[], run: Pick<RunSteps, 'stopBefore' | 'onStep'>): Promise<PageStepsResult> {
    const first = steps[0]
    if (first?.kind === 'open') await tabFor(context, first.url)
    const result = await runPageSteps(context, steps.map(pageStepOf), { ...run, needless: leavingOutSignIn(steps), patienceMs: PATIENCE_MS })
    return whyMissing(context, steps, result)
}

export type Replay = { version: TaughtVersion; values: TaughtValues; allowedSites: readonly string[]; signal?: AbortSignal; onStep?: (steps: PageStepOutcome[]) => void }

// Does again what a person showed, the last click included since they went through it, with no model at all.
// Every site it opens is checked before the first step, so that it never stops halfway for one.
export async function replayTask(screen: PageScreen, { version, values, allowedSites, signal, onStep }: Replay): Promise<PageStepsResult> {
    const filled = stepsWith(version, values)
    if ('problem' in filled) return refused(filled.problem)
    const urls = filled.steps.flatMap(step => (step.kind === 'open' ? [step.url] : []))
    const outside = urls.map(url => outsideAllowedSites(allowedSites, url)).find(Boolean)
    if (outside) return refused(outside, 'otherSite')
    return screen.use({ signal, opensWindow: true }, async context => {
        for (const url of new Set(urls)) await assertOpenableUrl(url)
        return replaySteps(context, filled.steps, { stopBefore: screen.stopBefore(signal), onStep })
    })
}
