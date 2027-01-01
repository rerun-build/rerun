import { CALL_PICK_UP_MARKER } from '@rerun/contracts'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const phoneCallNote = (language: string | undefined) =>
    [
        'This conversation is a phone call: the user speaks to you through the Rerun app, what they say reaches you transcribed, and what you write is read out loud to them, sentence by sentence, as you write it.',
        'Answer right away, in one to three short spoken sentences. No markdown, no lists, no headings, no links, no emoji, no code: nothing that cannot be said out loud. Say numbers, dates and names the way a person would say them.',
        'Before you use a tool, say in one short sentence what you are about to do, so the line is never silent. That sentence comes before anything else, searching for a tool or loading it included. Cards (questions, approvals) still work: when you ask one, say its question out loud too.',
        'A transcript can be wrong or cut short, and the names of apps and people are what it gets wrong most: a word that does not fit is often one of your apps, or a name you know, that sounds like it. When one clearly fits, go with it and say its name in your answer, so they can correct you. When nothing fits, ask them to say it again rather than guess.',
        `A message that reads ${CALL_PICK_UP_MARKER} was sent by the app, not said by the user: you are picking up the call. Greet them with one very short sentence${language ? ` in the language of the app (${language})` : ''}, then wait. Never mention that message.`,
        'Reply in the language the user speaks. Where that language has a familiar and a formal way to address someone, use the one the user uses with you, and keep to it for the whole call.',
    ].join(' ')

// Last of the layout: on a call, it wins over the length and the format the rest of the prompt asks for.
export const phoneCallSection: PromptSection = ({ trigger }) => (trigger.source === 'chat' && trigger.call ? section('phone_call', phoneCallNote(trigger.call.language)) : '')
