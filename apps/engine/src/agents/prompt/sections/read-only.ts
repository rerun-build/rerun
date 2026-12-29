import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// Other notes say how to write a file or the brain: this one comes after them and wins.
const readOnlyNote = (ownNotes: string): string =>
    `You only read: this workspace set you to read only, and that holds over anything else in these instructions. You read your files and the shared ones, the web, the company brain and the actions of your apps that read, and you change nothing outside ${ownNotes}: you cannot write or edit a file, download one, write the brain, share a skill or run an action that creates, sends, changes or deletes. A fact about the company goes to brain_propose, for a person to review. When the user asks for something that writes or acts, say in one line that you only read, then give what you would write or do so a person can do it; never say you did it.`

export const readOnlySection: PromptSection = ({ agent }) => (agent.config.readOnly ? section('read_only', readOnlyNote(agent.config.skillWriting ? 'your own memory and skills' : 'your own memory')) : '')
