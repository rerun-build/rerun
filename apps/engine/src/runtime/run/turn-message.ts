import type { ModelMessage } from 'ai'
import { contextTextPart, isCoworkerIntro, type MessageAuthor } from '@rerun/contracts'
import { calledByBlock, coworkerIntroBlock, nowBlock, privateSetupBlock, relayedBlock, skippedAnswersBlock, threadNoteBlock, userBlock, userLanguageBlock } from '../../agents/systemPrompt.js'
import { routineInConversation, type RunTrigger } from '../context.js'
import { signText } from '../message-authors.js'
import { ROUTINE_NOTHING_NEW_TOOL } from '../../tools/builtin/routine-outcome.js'
import { voiceTextForModel } from '../voice-turn.js'

type ContextPart = ReturnType<typeof contextTextPart>

// What the engine attaches around the user's words, marked as context so the chat never shows it.
type TurnContext = { before: ContextPart[]; after: ContextPart[] }

type TurnContextInput = {
    recall: string
    // What people reacted to since the last turn (`reactions-block.ts`), empty when nobody did.
    reactions?: string
    // The update of the workspace state, empty when the state rides in the system prompt.
    stateUpdate: string
    shared: boolean
    author: MessageAuthor | undefined
    memberInstructions: string
    trigger: RunTrigger
    timezone: string | null
    // What the person sent, read for the cues whose rules ride on that turn only: a skip, for a coworker
    // and the Chief of Staff alike, and the first message of a coworker just created.
    userText: string
    coworker: boolean
    quickReplies?: boolean
    // The run keeps how the coworker is set up to itself (`keepsSetupPrivate`), whatever started it.
    privateSetup?: boolean
}

// Read on every run of a routine in its conversation, not in the system prompt, which the chat's own
// turns share and keep cached.
const ROUTINE_IN_CONVERSATION_CUE = `This run of the routine happens in the conversation it was created in. If you find nothing new since your last message here, call ${ROUTINE_NOTHING_NEW_TOOL} and end your turn without writing anything. Write only when there is something new to tell, a question to ask or an error to report.`

// The state goes before the user's words and the rest after them: what the model reads last
// before it answers is what the person wrote, or it takes the state's language for theirs.
// A shared conversation already signs each turn with its sender.
export function turnContext({ recall, reactions = '', stateUpdate, shared, author, memberInstructions, trigger, timezone, userText, coworker, quickReplies = false, privateSetup = false }: TurnContextInput): TurnContext {
    const chat = trigger.source === 'chat' ? trigger : undefined
    const cues = chat ? [skippedAnswersBlock(userText), threadNoteBlock(userText), coworkerIntroBlock(coworker && isCoworkerIntro(userText), quickReplies)] : routineInConversation(trigger) ? [ROUTINE_IN_CONVERSATION_CUE] : []
    const suffix = [...cues, reactions, recall, shared ? '' : userBlock(author?.name), shared ? '' : memberInstructions, relayedBlock(author), calledByBlock(trigger), userLanguageBlock(chat?.userLanguage), privateSetupBlock(privateSetup), nowBlock(undefined, timezone)].filter(Boolean).join('\n\n')
    return { before: stateUpdate ? [contextTextPart(stateUpdate)] : [], after: suffix ? [contextTextPart(suffix)] : [] }
}

export function userTurn(text: string, { before, after }: TurnContext): ModelMessage {
    return { role: 'user', content: [...before, { type: 'text', text }, ...after] }
}

// The words the model reads: a voice message as its transcript, signed by its sender in a shared
// conversation. The row keeps them as they were sent.
export function modelTurnText(userText: string, shared: boolean, author: MessageAuthor | undefined): string {
    const spoken = voiceTextForModel(userText)
    return shared ? signText(spoken, author) : spoken
}

const CONTINUE_AFTER_STOP = 'This turn stopped partway through. Continue from where it left off.'

// The turn is already stored and ends the history, unless the model that ran out had started to
// answer: a turn has to end on the user's side, so a note asks the backup, or the plan once it is
// back, to carry on.
export function continuationTurn(history: ModelMessage[]): ModelMessage[] {
    if (history.at(-1)?.role === 'user') return history
    return [...history, { role: 'user', content: [contextTextPart(CONTINUE_AFTER_STOP)] }]
}
