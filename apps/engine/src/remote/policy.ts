import { analyzeCommand, shellOfComputer, type CommandAnalysis, type RemoteComputerView } from '@rerun/contracts'
import { productName } from '../brand/brand.js'
import { refusedCommand } from './command-policy.js'

export type CommandVerdict = { allowed: boolean; analysis: CommandAnalysis }

// What a computer's settings let through without a card. `ask` lets nothing through; `remember`
// lets a command through when every program it starts was always allowed and it hides nothing;
// `full` lets everything through. What never runs (command-policy.ts) is decided before this.
export function commandVerdict(view: Pick<RemoteComputerView, 'settings' | 'facts'>, command: string): CommandVerdict {
    const analysis = analyzeCommand(command, shellOfComputer(view.facts?.shell))
    const { mode, allowedPrograms } = view.settings
    if (mode === 'full') return { allowed: true, analysis }
    if (mode === 'ask' || analysis.opaque || analysis.programs.length === 0) return { allowed: false, analysis }
    const allowed = new Set(allowedPrograms.map(program => program.toLowerCase()))
    return { allowed: analysis.programs.every(program => allowed.has(program)), analysis }
}

// What the computer's owner has not let through without anyone in a chat, whether it is online or not.
export function computerSettingsRefusal(view: RemoteComputerView, command: string): string | null {
    const name = `#${view.handle}`
    if (!view.settings.unattended) return `${name} only takes work while someone is in a chat: its owner switched off work without anyone there.`
    const verdict = commandVerdict(view, command)
    if (verdict.allowed) return null
    if (verdict.analysis.opaque) return `${name} asks before running this command, since it hides what it runs (a substitution, a shell or a program named by its path). Write the program by its name, or give ${name} full access in its settings.`
    const programs = verdict.analysis.programs.join(', ')
    return `${name} asks before running ${programs || 'this command'}: allow ${programs ? 'it' : 'the program'} always in the settings of ${name}, or give it full access.`
}

// Why the computer cannot take the command now, said to whoever reads the run's output.
export function computerRefusal(view: RemoteComputerView, command: string): string | null {
    const name = `#${view.handle}`
    const refused = refusedCommand(command, view)
    if (refused) return `Not run on ${name}: ${refused}.`
    if (!view.online) return `${name} was offline: the ${productName()} app is not running on it, or it is asleep. Nothing was run.`
    if (view.paused) return `${name} is paused by its owner. Nothing was run.`
    const refusal = computerSettingsRefusal(view, command)
    return refusal ? `${refusal} Nothing was run.` : null
}
