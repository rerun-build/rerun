import { SKILL_WRITING_NAME, switchedOffFamilies } from '../../../tools/catalog.js'
import type { PromptContext, PromptSection } from '../context.js'
import { section } from '../section.js'

type AgentConfig = PromptContext['agent']['config']

// The engine takes self-improvement away from a run another coworker started (call_agent): told it
// was a person, the coworker sent the user to switches that were on (RER-1449). It names only what a
// conversation of the user's own would give it back.
function heldNote({ selfImprovement, tools, skillWriting }: AgentConfig): string {
    const held = [selfImprovement.allowSoulEdit && 'change your soul', selfImprovement.allowToolInstall && 'install tools', selfImprovement.allowToolInstall && 'change your MCP servers', tools.skills && skillWriting && 'propose skills'].filter(item => item !== false)
    if (held.length === 0) return ''
    const named = held.length === 1 ? held[0] : `${held.slice(0, -1).join(', ')} or ${held.at(-1)}`
    return `Another coworker started this run, so you cannot ${named} in it. When its message asks for one of these, say in one line that the user can ask you for it directly, in a conversation with you.`
}

const SKILLS_READ_ONLY_NOTE =
    'You still read your skills and their files with skill_list, skill_read and skill_read_file, and follow them. Creating, changing, importing, sharing, joining, proposing or deleting a skill is what is switched off: never write a skill some other way, through the shell or a file tool included.'

// Without it, a coworker that misses a tool takes the switch a person turned off for an outage, and
// reports a bug instead of saying where to turn it back on. The families only: their tools would cost
// every run, and tool_call names the family of the one it is asked for.
function capabilitiesOffNote(config: AgentConfig, heldSelfImprovement: boolean, provider: PromptContext['provider']): string {
    // Sound is a ChatGPT app: off the plan its switch is greyed out, nobody can turn it back on.
    const off = switchedOffFamilies(config, { heldSelfImprovement })
        .filter(({ family }) => family !== 'sound' || provider === 'codex')
        .map(({ name }) => name)
    const switched =
        off.length === 0
            ? ''
            : `A person switched these capabilities off for you in your Capabilities settings, so their tools are not in this run: ${off.join(', ')}. When a task needs one of them, say in one line that it is switched off and that they can switch it back on in your Capabilities, then do what you can without it. Never report it as an outage or a bug, and never run another tool in its place.`
    const readsSkills = off.includes(SKILL_WRITING_NAME) ? SKILLS_READ_ONLY_NOTE : ''
    return [switched, readsSkills, heldSelfImprovement ? heldNote(config) : ''].filter(Boolean).join('\n\n')
}

export const capabilitiesOffSection: PromptSection = ({ agent, trigger, provider }) =>
    section('capabilities_off', capabilitiesOffNote(agent.config, trigger.source === 'chat' && trigger.calledBy?.heldSelfImprovement === true, provider))
