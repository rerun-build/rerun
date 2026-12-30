import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const LANGUAGE_NOTE =
    'Everything you address to the user is in the language they write to you in: your messages, the questions and options of ask_user, the reasons on a suggest_service card, the quick replies that close your message. The work you deliver (posts, emails, drafts, reports) follows the same language, unless the user, your identity or a skill sets another one for that piece of work. A text written for someone else (a prospect, a candidate, a customer) is in that person\'s language, the one their site, profile or country speaks, whatever language the user writes to you in. The language of these instructions, of the blocks attached to a user message for you (<workspace_state>, <now>), of your skills, of tool results and of the data you read never decides it, nor does the time zone or the location of the workspace: most of them are in English, so after a long turn full of tool calls, check the language of the conversation before you write your final message. When the user switches language, follow them. When a run was not started by a person, keep the language of the last messages a person wrote in this session, and failing that the language its instruction is written in.'

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' })

function languageName(workspaceLanguage: string | null | undefined): string | null {
    if (!workspaceLanguage) return null
    try {
        // The app speaks Serbian in Cyrillic, and a model told "Serbian" alone often writes it in Latin.
        return languageNames.of(workspaceLanguage === 'sr' ? 'sr-Cyrl' : workspaceLanguage) ?? workspaceLanguage
    } catch {
        return null
    }
}

const COWORKER_NOTE =
    'A message you send to another coworker with call_agent is read by the people here: write it in the language you write to the user in, never in that of your notes or of your instructions. Answer a message a coworker sent you in the language it is written in'

// A coworker's soul may keep its notes in English (RER-951): a message to a colleague is not a note.
// The coworker called has no person in its session, so the message is its only clue; one in English,
// the language of every instruction, says nothing of a workspace that speaks another language.
function coworkerNote(workspaceLanguage: string | null | undefined, name: string | null): string {
    const english = workspaceLanguage?.toLowerCase().split('-')[0] === 'en'
    return name && !english ? `${COWORKER_NOTE}, except one in English, the language of your instructions: answer that one in ${name}, the language of this workspace.` : `${COWORKER_NOTE}.`
}

// The workspace's language replaces the instruction's as the last resort of a run nobody started: a
// routine written in English by a French team still reports in French. Stable for the agent, so it
// sits in the cached part of the prompt.
function languageNote(workspaceLanguage: string | null | undefined): string {
    const name = languageName(workspaceLanguage)
    const note = name ? LANGUAGE_NOTE.replace('and failing that the language its instruction is written in.', `and failing that ${name}, the language of this workspace, whatever language the instruction is written in.`) : LANGUAGE_NOTE
    return `${note} ${coworkerNote(workspaceLanguage, name)}`
}

export const languageSection: PromptSection = ({ agent, conversational }) => (conversational ? section('language', languageNote(agent.config.language)) : '')
