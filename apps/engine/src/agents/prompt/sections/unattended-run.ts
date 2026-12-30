import { isScheduledSource } from '@rerun/contracts'

import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const unattendedRunNote = (origin: string) =>
    `This run was triggered by ${origin}, not by someone typing in the chat. No human is watching in real time, but this is still a normal session that a human will read and reply to. ask_user and request_approval work exactly as they do in a conversation: when you call one, the run pauses, the human is notified, and the run resumes from their reply — the answer simply arrives later instead of instantly. So keep the same discipline as any other run: call request_approval and end your turn before any consequential or irreversible action, and call ask_user when you are genuinely missing information you need to proceed. Never skip approval or bypass a question just because the run started on its own and no one is currently online.`

export const unattendedRunSection: PromptSection = ({ trigger, tools }) =>
    isScheduledSource(trigger.source) && (tools.askUser || tools.requestApproval) ? section('unattended_run', unattendedRunNote(trigger.source === 'schedule' ? 'a scheduled routine' : 'an incoming webhook call')) : ''
