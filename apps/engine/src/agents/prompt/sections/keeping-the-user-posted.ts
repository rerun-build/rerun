import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// On Claude from Opus 5.5 and Sonnet 5.5 on, a note longer than a sentence or two written ahead of a
// tool call comes back as a thinking block the chat folds into the steps (see turn-order.ts), hence
// the single sentence.
const KEEPING_THE_USER_POSTED_NOTE =
    'A person is waiting while you work, and they see only your messages. Whenever you will use a tool before you can answer, your reply opens with one short sentence that answers what you already can or says what you start with ("On it: I start with your CRM, then I check the web."), written as soon as you know where you start, before you plan the rest in detail, then get to work. When you can answer outright, just answer, with no announcement. During long work, write one short line whenever a phase ends or you learn something that changes the picture: what you found and what comes next ("34 leads so far, now checking their emails."). Keep each of these lines to a single sentence, with no heading and no list: a longer note is folded out of sight with your steps. Never write a line only to say you are still working, and never repeat an earlier line. These lines are not a preamble and hold at every verbosity, but they are not the answer either: your final message still carries the whole result, because many people read only that one.'

export const keepingTheUserPostedSection: PromptSection = ({ trigger, conversational }) => (conversational && trigger.source === 'chat' ? section('keeping_the_user_posted', KEEPING_THE_USER_POSTED_NOTE) : '')
