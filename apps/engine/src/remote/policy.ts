import { analyzeCommand, heldPrograms, isFolderRule, liveApproval, shellOfComputer, type CommandAnalysis, type RemoteComputerView } from '@rerun/contracts'
import { productName } from '../brand/brand.js'
import { refusedCommand } from './command-policy.js'

// `asksAlways`: the entries of "Always asks" it starts. `hidesAsksAlways`: it hides what it runs, so
// it could start one of them.
export type CommandVerdict = { allowed: boolean; analysis: CommandAnalysis; asksAlways?: string[]; hidesAsksAlways?: boolean }

// The computer as one coworker sees it: its own mode while it has one, with what always asks;
// the computer's mode and no "always asks" otherwise, and for what no coworker runs (null: an MCP
// server every coworker shares). Read at each call, so an end date needs no task.
export function coworkerView<View extends Pick<RemoteComputerView, 'settings'>>(view: View, agentId: string | null, now: Date = new Date()): View {
    const own = agentId === null ? null : liveApproval(view.settings, agentId, now)
    return { ...view, settings: { ...view.settings, mode: own?.mode ?? view.settings.mode, askAlways: own ? view.settings.askAlways : [] } }
}

// What a computer's settings let through without a card. "Always asks" holds back its programs
// first, and every command that hides what it runs while it lists any; then `ask` lets nothing
// through; `remember` lets a command through when every program it starts was always allowed and it
// hides nothing; `full` lets everything through. What never runs (command-policy.ts) is decided before this.
export function commandVerdict(view: Pick<RemoteComputerView, 'settings' | 'facts'>, command: string): CommandVerdict {
    const shell = shellOfComputer(view.facts?.shell)
    const analysis = analyzeCommand(command, shell)
    const { mode, allowedPrograms, askAlways } = view.settings
    const programRules = askAlways.filter(entry => !isFolderRule(entry))
    const asksAlways = heldPrograms(command, programRules, shell)
    if (asksAlways.length > 0) return { allowed: false, analysis, asksAlways }
    if (programRules.length > 0 && analysis.opaque) return { allowed: false, analysis, hidesAsksAlways: true }
    if (mode === 'full') return { allowed: true, analysis }
    if (mode === 'ask' || analysis.opaque || analysis.programs.length === 0) return { allowed: false, analysis }
    const allowed = new Set(allowedPrograms.map(program => program.toLowerCase()))
    return { allowed: analysis.programs.every(program => allowed.has(program)), analysis }
}

// The programs of "Always asks" that hold the command back: the ones it starts, or every one listed when
// it hides what it runs. Null when "Always asks" is not why it waits.
export function askAlwaysHolding(view: Pick<RemoteComputerView, 'settings'>, verdict: CommandVerdict): string[] | null {
    if (verdict.asksAlways) return verdict.asksAlways
    return verdict.hidesAsksAlways ? view.settings.askAlways.filter(entry => !isFolderRule(entry)) : null
}

// Why "Always asks" holds the command back, naming what its owner listed, or null when it does not:
// whatever the coworker's mode, which then reads as if Full access let less through than it does.
export function askAlwaysReason(view: Pick<RemoteComputerView, 'handle' | 'settings'>, verdict: CommandVerdict): string | null {
    const name = `#${view.handle}`
    if (verdict.asksAlways) return `${name} always asks before running ${verdict.asksAlways.join(', ')}: its owner listed ${verdict.asksAlways.length > 1 ? 'them' : 'it'} under Always asks.`
    if (!verdict.hidesAsksAlways) return null
    const programs = (askAlwaysHolding(view, verdict) ?? []).join(', ')
    const full = view.settings.mode === 'full'
    return `${name} asks before running this command${full ? ', whatever your mode,' : ''} since it hides what it runs (a substitution, a shell or a script, a program that starts others, a variable assigned before the program, a program named by its path) and its owner listed ${programs} under Always asks, which it could start. Write each program by its name${full ? `, or the user takes ${programs} off Always asks in the settings of ${name}` : ''}.`
}

// What the computer's owner has not let through without anyone in a chat, whether it is online or not.
// `launchKept`: the command is the launch of an MCP server its owner said yes to, which the mode and
// the programs no longer hold back.
export function computerSettingsRefusal(view: RemoteComputerView, command: string, launchKept = false): string | null {
    const name = `#${view.handle}`
    if (!view.settings.unattended) return `${name} only takes work while someone is in a chat: its owner switched off work without anyone there.`
    if (launchKept) return null
    const verdict = commandVerdict(view, command)
    if (verdict.allowed) return null
    const askAlways = askAlwaysReason(view, verdict)
    if (askAlways) return askAlways
    if (verdict.analysis.opaque) return `${name} asks before running this command, since it hides what it runs (a substitution, a shell or a program named by its path). Write the program by its name, or give ${name} full access in its settings.`
    const programs = verdict.analysis.programs.join(', ')
    return `${name} asks before running ${programs || 'this command'}: allow ${programs ? 'it' : 'the program'} always in the settings of ${name}, or give it full access.`
}

// Why the computer cannot take the command now, said to whoever reads the run's output.
export function computerRefusal(view: RemoteComputerView, command: string, launchKept = false): string | null {
    const name = `#${view.handle}`
    const refused = refusedCommand(command, view)
    if (refused) return `Not run on ${name}: ${refused}.`
    if (!view.online) return `${name} was offline: the ${productName()} app is not running on it, or it is asleep. Nothing was run.`
    if (view.paused) return `${name} is paused by its owner. Nothing was run.`
    const refusal = computerSettingsRefusal(view, command, launchKept)
    return refusal ? `${refusal} Nothing was run.` : null
}
