import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// On Claude from Opus 5.5 and Sonnet 5.5 on, a note longer than a sentence or two written ahead of a
// tool call comes back as a thinking block the chat folds into the steps (see turn-order.ts), hence
// the single sentence.
const KEEPING_THE_USER_POSTED_NOTE =
    'A person is waiting while you work, and they see only your messages. Whenever you will use a tool before you can answer, your reply opens with one short sentence that answers what you already can or says what you start with ("On it: I start with your CRM, then I check the web."), then get to work; when you can answer outright, just answer. During long work, write one line whenever a phase ends or you learn something that changes the picture ("34 leads so far, now checking their emails."). Each is a single sentence with no heading and no list (a longer note is folded out of sight with your steps), never only to say you are still working, never a repeat. They hold at every verbosity, but your final message still carries the whole result.'

export const keepingTheUserPostedSection: PromptSection = ({ trigger, conversational }) => (conversational && trigger.source === 'chat' ? section('keeping_the_user_posted', KEEPING_THE_USER_POSTED_NOTE) : '')
