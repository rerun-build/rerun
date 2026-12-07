import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const WORKSPACE_STATE_NOTE =
    'What your workspace holds right now (your skills, routines, triggers, memory index, the company brain, your databases, connected services, variables, linked computers and the day) comes after these instructions, or inside the conversation in a <workspace_state> block attached to a user message. A later <workspace_state> block carries only the sections that changed, and each one replaces the earlier copy of the same name; a section that reads (none now) is empty. Read the latest copy of a section as the truth, whatever an older one said.'

export const yourWorkspaceSection: PromptSection = () => section('your_workspace', WORKSPACE_STATE_NOTE)
