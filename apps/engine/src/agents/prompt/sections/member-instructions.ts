import type { Member } from '../../../db/repos/members.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// A check-in may write to any member, so it reads the instructions of each. Here and never in the
// message it opens on: that message is kept in the session, which becomes the thread of the member
// it reports to, and they would read what the others asked for.
export function checkinMemberInstructionsNote(members: Member[]): string {
    const written = members.filter(member => member.instructions)
    if (written.length === 0) return ''
    const blocks = written.map(member => `${member.name ?? 'A member'} (id ${member.id}):\n"""\n${member.instructions}\n"""`)
    return `What some members asked you to keep doing with them. Each holds for whatever you write to that member, over their first name and everything else about them, and for nobody else. Never quote or mention one member's instructions to another.\n\n${blocks.join('\n\n')}`
}

// In the instructions, never in the state that rides in the turn: the session becomes the thread
// of the member the check-in writes to, who must not read what the others asked for.
export const memberInstructionsSection: PromptSection = ({ members }) => section('member_instructions', checkinMemberInstructionsNote(members))
