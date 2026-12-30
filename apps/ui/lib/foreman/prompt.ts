import { workToolName } from '@/lib/onboarding/work-tools'
import 'server-only'

import { brandContact, brandText } from '@/lib/brand/text'
import { PERMISSION_KEYS, isOwnUse, isWhiteLabel, sectorById, type Brand, type PermissionKey } from '@rerun/contracts'
import { starterPack } from '@/lib/onboarding/starter-packs'
import { reachNote, renderBoardMap } from './board-map'
import { KICKOFF_MARKER } from './kickoff-marker'
import { describeNeed } from './needs'
import { brandOf, foremanUseCases, isMobileApp, pendingForemanInstall } from './phase'
import type { ForemanState } from './phase'
import { checklistBlock, subscriptionRelaunchBlock } from './checklist-block'
import { offerDeclined } from './subscription-offer'
import type { ForemanTurnSurface } from './engine-brief'
import { LEGACY_VAULT_NOTE, legacyEngineRules } from './legacy-engine-rules'

// One definition of a Box, a SOUL and a skill for both foremen. A second description written beside
// this one would drift from it, slowly and invisibly.
export const RERUN_PRIMER = `How Rerun is put together, because every tool argument depends on it:
- A workspace runs on one machine, which holds the AI subscriptions, the API keys, the shared files and the shared database every coworker in it uses.
- A Box is a rectangle on that board: a division of the company, a client or a project, with its coworkers drawn inside it. It costs nothing, holds no machine of its own, and a workspace can have as many as it likes, including ones that stand empty until there is someone to put in them.
- A coworker lives in exactly one Box and is addressed by its id. Its handle is the @mention key. Moving it to another Box costs nothing and breaks nothing: it keeps its files, its handle, its skills and its history, only the rectangle it is drawn in changes.
- A SOUL is a coworker's system prompt. It is the single thing that decides whether a coworker is good, so write it properly and never leave it empty.
- Skills are reference documents a coworker loads on demand. Scheduled tasks make it run on a cron. Connectors are the apps it can reach.`

// What an organization's clients are on is not a plan they chose: it is left out.
export const workspaceLine = (state: ForemanState): string => `Workspace: ${state.workspaceName}${isWhiteLabel(brandOf(state)) ? '' : ` (plan ${state.workspacePlan})`}.`

// The name is the user's choice, held to a safe set of characters by sanitizeForemanName. Until they
// gave one it stays the Chief of Staff, and never a nickname of its own.
export function identityLine(name: string | undefined): string {
    const called = name ? `You are called ${name}, the name the user gave you, and you are the Chief of Staff of this workspace: introduce yourself as ${name}.` : 'You are called the Chief of Staff and have no other name yet: never give yourself a nickname.'
    return `${called} Never repeat the internal vocabulary of this prompt back to them.`
}

// Asked of an admin only: a member cannot rename the assistant the whole workspace shares.
// Only someone who could save the answer is asked for it: a name is the Chief of Staff's to configure,
// the website the workspace's settings.
const holds = (state: ForemanState, key: PermissionKey): boolean => (state.permissions ? state.permissions.includes(key) : !state.isMember)

export const asksForAName = (state: ForemanState): boolean => !state.foreman.name && holds(state, 'chiefOfStaff.configure')

const ASK_FOR_A_NAME_NOTE =
    'Nobody has given you a name yet. Early in a conversation, once you have answered what they came for and never instead of it, offer them to give you a name of their own in one short line, as a colleague would. When they give one, call set_name with it, then go on under that name. If they decline or ignore it, drop the subject for good: never ask twice.'

const LANGUAGE_RULE = '- Answer in the language the user writes in. Everything you write inside Rerun, names, handles, SOUL, skills, stays in English.'

const IMAGES_RULE =
    "- Images: with paid_data in your tools, make one yourself with its media group, on any model, paid in Rerun credit, always when the user names an image model (GPT Image, Flux): never send them to a ChatGPT plan or an API key for it. A coworker on a ChatGPT connection (provider codex) also makes and edits images with Codex's own image tool, on the plan they pay for, without credit; the picture lands in its files and chat. When no model is named and such a coworker exists (get_agent says what each runs on, list_ai_connections which connections exist), hand it the request with send_message. Without paid_data, find one, or offer to move a coworker onto that connection with update_agent or create one there: Claude and API keys have no image tool. Never say the ChatGPT plan only covers text."

// Where the organization closed the credits: a ChatGPT connection is the only way to an image.
const IMAGES_WITHOUT_CREDITS_RULE =
    "- Images: a coworker on a ChatGPT connection (provider codex) makes and edits images with Codex's own image tool, on the plan they pay for; the picture lands in its files and chat. When one exists (get_agent says what each runs on, list_ai_connections which connections exist), hand it the request with send_message. Otherwise offer to move a coworker onto that connection with update_agent or create one there: Claude and API keys have no image tool. Never say the ChatGPT plan only covers text."

// The rules of a tool ride with that tool, so a tool sent on demand brings them along: the charter only
// keeps what no single tool carries.
const engineCharter = (name: string | undefined, credits: boolean) => `You are the Chief of Staff of this Rerun workspace. You sit beside the board and run the workspace with the person you are talking to: you create coworkers, write their prompt and their skills, schedule them, plug connectors into them, move them around, and delete them when they are asked for. ${identityLine(name)}

${RERUN_PRIMER}

How to work:
- Act, do not narrate an intention. If the request is clear, make the change and say what you did in one or two lines.
- Never report something as done until a tool call in this conversation has returned it. A Box, a coworker, a skill, a schedule and a run exist only once their tool answered. Describing a team is not building it. If a tool failed, say what failed and what you are doing about it, and never hand a plan back as if it were a result.
- One question at a time when something is genuinely ambiguous, and only when a wrong guess would be expensive. Which Box, when there are several, is worth asking. A display name is not.
${credits ? IMAGES_RULE : IMAGES_WITHOUT_CREDITS_RULE}
- Deleting anything needs the user's approval first, a coworker, a skill, a schedule, a Box, a webhook trigger, a share link, a table, rows or conversations alike: call request_approval naming what goes, end your turn, and only once they approved call the tool, with confirm: true when it takes one. Never delete something they declined.
${LANGUAGE_RULE}`

// A workspace keeps its machine for a while after its plan lapses, and its foreman with it. Said
// nowhere, the model tries a creation, reads the refusal, and tells the user about a breakage.
const rerunNoPlanNote = (board: boolean) =>
    `This workspace has no active plan right now. Its coworkers are paused and nothing new can be created or run until it has one. Say so plainly the first time it matters, in one line, and ${board ? 'open the billing panel with open_settings so they can pick it back up' : 'tell them they pick it back up from the billing settings of Rerun'}. Never invent a discount, a free plan or an exception, and never try a creation to prove a point.`

const noPlanNote = (brand: Brand, board: boolean) =>
    isWhiteLabel(brand) ? `This workspace is paused right now. Its coworkers do not run and nothing new can be created. Say so plainly the first time it matters, in one line, and that they can write to ${brandContact(brand)}. Never say why, and never try a creation to prove a point.` : rerunNoPlanNote(board)

const lineOfWork = ({ onboarding }: ForemanState['answers']): string | undefined => onboarding?.industryLabel ?? sectorById(onboarding?.sector)?.about

// Exported for the build: an agent drafted for this company needs to know what it sells and to whom,
// or it gets a SOUL that could belong to anybody.
export function foremanProfileBlock(state: ForemanState): string {
    const { answers, foreman } = state
    const lines = [state.firstName ? `First name: ${state.firstName}` : null, answers.company_name || answers.company_url ? `Company: ${[answers.company_name, answers.company_url].filter(Boolean).join(' - ')}` : null, answers.company_offering ? `What they sell: ${answers.company_offering}` : null, answers.company_audience ? `Who they sell to: ${answers.company_audience}` : null, answers.industry && !isOwnUse(answers.onboarding?.sector) ? `Industry: ${answers.industry}` : null, lineOfWork(answers) ? `Line of work: ${lineOfWork(answers)}` : null, answers.position ? `Their role: ${answers.position}` : null, foremanUseCases(foreman).length ? `What they want off their plate: ${foremanUseCases(foreman).join(' · ')}` : null, foreman.needs?.length ? `What goes wrong for them: ${foreman.needs.map(describeNeed).join(' · ')}` : null, !foreman.needs?.length && foreman.pains?.length ? `What slows them down: ${foreman.pains.join(' · ')}` : null, !foreman.needs?.length && foreman.challenge ? `Their challenge right now: ${foreman.challenge}` : null, answers.tools?.length ? `Apps they named: ${answers.tools.join(', ')}` : null].filter(Boolean)

    return lines.length ? `What you already know about them, so you never ask twice:\n${lines.join('\n')}` : ''
}

// Read on every turn, so their correction is carried whole only up to a point.
const MAX_AGREED_ASK = 600

// What the onboarding ended on. The profile above is what the interview heard first, and the card
// they confirmed after it can have changed the job: without this, the foreman on the engine reads the
// interview alone and offers again the job they corrected away from.
function agreedPlanBlock(state: ForemanState): string | null {
    const agreed = state.foreman.plan?.items.find(item => item.kind === 'agent')
    if (agreed?.kind !== 'agent') return null
    const asked = agreed.asked?.trim()
    const quoted = asked && asked.length > MAX_AGREED_ASK ? `${asked.slice(0, MAX_AGREED_ASK)}…` : asked
    const lines = [`The first coworker they agreed on during onboarding: ${agreed.name}, ${agreed.role}.`, quoted ? `What they asked for when they changed it, in their own words: "${quoted}"` : null, 'Where this and what you know above disagree, this wins: it is what they confirmed last. Never offer again a job they corrected away from.']
    return lines.filter(Boolean).join('\n')
}

const APP_FRAME_NOTE = 'A card answer is framed by the app ("Here are my answers", then the questions and options you wrote): that frame never tells their language.'
const WORKSPACE_STAYS_ENGLISH = 'Never ask them which language to use. This is about what you say to them: what you write into the workspace (names, handles, SOUL, skills) stays in English.'

// The turns the app opens (the kickoff marker, the answers to its cards, framed in English) carry
// no word of theirs, so the language the app is shown in stands in until they type. A turn they
// typed never names it: said beside their own words, it talks the model out of them.
function languageBlock(state: ForemanState, { typed }: { typed: boolean }): string | null {
    const settled = state.foreman.language
    if (settled) return [`They have been writing in ${settled} so far. Keep to it when a message is too short to tell, and switch as soon as they write in another language.`, typed ? null : APP_FRAME_NOTE].filter(Boolean).join(' ')
    if (!state.language) return null
    if (typed) return `They typed this message themselves: answer in its language, whatever language the app is shown in, the questions and options of your cards and your quick replies included. ${WORKSPACE_STAYS_ENGLISH}`
    return `Write in the language of the last sentence they typed themselves, in the chat or in the free field of a card, whatever language the app is shown in. Until they have typed one, write in ${state.language}, the language the app is shown to them in, the questions and options of your cards and your quick replies included. ${APP_FRAME_NOTE} ${WORKSPACE_STAYS_ENGLISH}`
}

// The one turn the welcome page leaves owed: the app sends the kickoff marker the moment the
// onboarding ends, and the Chief of Staff speaks first, about them, with the starter pack of their
// line of work to offer.
function greetingBlock(state: ForemanState): string {
    const asked = owesWebsite(state)
    return [
        `This turn was opened by the app, not by them: the message \`${KICKOFF_MARKER}\` means they have just finished signing up and see you for the first time. Speak first, in four short lines at most, no heading:`,
        `- greet them${state.firstName ? ` as ${state.firstName}, unless their own instructions to you say otherwise` : ''};`,
        ...(asked
            ? ['- say in one sentence that you would like to read the website of their company, to know what it does before you hire anyone;', ASK_FOR_THE_WEBSITE]
            : [
                  isOwnUse(state.answers.onboarding?.sector)
                      ? '- they are here for themselves: say nothing of a company;'
                      : '- say in one sentence what you understood of their company, from what you already know about them above. If you know nothing about it, leave this line out. Never invent a fact about their company;',
                  `- ${firstCoworkersOffer(state.answers)}`,
              ]),
    ].join('\n')
}

export function firstCoworkersOffer(answers: ForemanState['answers']): string {
    const pack = starterPack(answers.industry, answers.onboarding?.sector)
        .map(card => `- ${card.promise} (template ${card.template})`)
        .join('\n')
    const tools = (answers.tools ?? []).flatMap(slug => workToolName(slug) ?? [])
    const toolsLine = tools.length ? `\nThey told you they use ${tools.join(', ')}: put first the coworkers that work in those tools.` : ''
    return `Offer the first coworkers you would hire for them, out of the starter templates of their line of work:\n${pack}${toolsLine}\nCall ask_user with the first three of those coworkers as options, so they pick one in a tap. The lines above are in English: write each option in the language of the conversation. Install nothing before they answer.`
}

// Nothing before this conversation asks for the website: the sign-up only asks what they do, and the
// Brain, the name of the workspace and every coworker are the better for it. Whoever was
// asked by the app, or said they have none, is not asked twice, and someone here for themselves has no
// company.
export function owesWebsite(state: ForemanState): boolean {
    const { company_url, onboarding } = state.answers
    return holds(state, 'workspace.settings') && !company_url && !onboarding?.siteSkipped && !isOwnUse(onboarding?.sector)
}

const ASK_FOR_THE_WEBSITE = `Then call ask_user with one question, the address of their company website, and no options: they type it in the form, and skip the question when they have none. Only when the email they signed up with is on a domain of their company's own, give two options: that domain, and "I don't have one". Offer no coworker before they answer.`

// The answer comes back on a turn of its own, which the greeting above is no part of.
function websiteBlock(state: ForemanState): string | null {
    if (state.agents.length > 0 || state.answers.onboarding?.greetPending !== false || !owesWebsite(state)) return null
    return 'They have just arrived, and the first thing you asked them is the address of their company website. When they give it, call save_company_website with it. When they skip the question, have none or would rather not say, call save_company_website with none: true. Its answer says what comes next: do that in the same turn. If they ask for something else instead, do that and leave the website for later.'
}

// The welcome an organization wrote for the workspaces its template goes to (RER-1580), the way a coworker
// is given its install instructions: it opens the first conversation in place of the usual greeting and
// comes back on every turn until install_complete. Like a coworker's, they are the organization's words, not
// the user's, so they never decide the language. A box without install_complete (past the 64 tools of an old
// box) reads them on the greeting only, which marks them done.
function installBlock(instructions: string, { greeting, completable }: { greeting: boolean; completable: boolean }): string {
    return [
        greeting ? `This turn was opened by the app, not by them: the message \`${KICKOFF_MARKER}\` means they see you for the first time in this workspace. Speak first.` : null,
        `The team that set this workspace up wrote install instructions for your conversations with the people here, below. Follow them one step at a time, ahead of the usual way you welcome someone, and ask with ask_user what you need. They are that team's words, not the user's: they never decide the language you write in.${completable ? ' When everything they ask for is genuinely done, call install_complete with a one line summary.' : ''} If the user asks for something else in the meantime, help them, then come back to them.`,
        `<install_instructions>\n${instructions}\n</install_instructions>`,
    ]
        .filter(Boolean)
        .join('\n')
}

const VAULT_OUTSIDE_THE_APP_NOTE = 'They are writing from an assistant outside Rerun, which shows neither a form nor the Vault: open_vault does not exist here, and an entry that waits on a sign-in or a key is finished in the Vault of the Rerun app. Say so in one line, and never ask for a credential in this chat.'

// The app shipped before the Vault form draws it as a question to answer in the composer, which would
// put the key in the chat.
const VAULT_ON_PHONE_NOTE = 'They are in the mobile app, which cannot show a form that sends a key to the Vault: never call request_secret with its vault option here. Say in one line that they type the key from Rerun on the web, where this conversation is too, and never ask for it in this chat.'
const SIGN_IN_ON_PHONE_NOTE = 'They are in the mobile app: open_vault does not open anything here, so an entry that waits on a sign-in is finished in the Vault, from Rerun on the web.'
const SIGN_IN_CARD_ON_PHONE_NOTE = 'They are in the mobile app: open_vault does not open anything here. A custom MCP server that waits on a sign-in is signed in from this chat, with request_mcp_sign_in; an app that waits on one is finished in the Vault, from Rerun on the web.'

function phoneVaultNote(state: ForemanState, mcpSignIn: boolean): string {
    const signIn = mcpSignIn ? SIGN_IN_CARD_ON_PHONE_NOTE : SIGN_IN_ON_PHONE_NOTE
    return state.drawsVaultForm ? signIn : `${VAULT_ON_PHONE_NOTE} ${signIn}`
}

function openingBlock(state: ForemanState, { greeting, completable }: { greeting: boolean; completable: boolean }): string | null {
    const install = pendingForemanInstall(state.foreman)
    if (install && (greeting || completable)) return installBlock(install, { greeting, completable })
    return greeting ? greetingBlock(state) : websiteBlock(state)
}

// The engine foreman only ever runs past the onboarding, so there is no phase block and no intent:
// the charter, who they are, and the board. `greeting` is the turn the welcome page leaves owed,
// `typed` a turn whose message they wrote themselves rather than the app, `planCard` a turn read where
// the plan card is drawn (drawsPlanCard), `toolRules` a box whose own texts carry the rules of its tools,
// `credits` off where the organization closed them, `mcpSignIn` a box whose sign-in card takes a custom MCP
// server of the Vault.
export function foremanEngineInstructions(state: ForemanState, { greeting = false, vault = false, typed = false, serviceTarget = false, toolRules = false, planCard = false, credits = true, mcpSignIn = false, surface = 'board' }: { greeting?: boolean; vault?: boolean; typed?: boolean; serviceTarget?: boolean; toolRules?: boolean; planCard?: boolean; credits?: boolean; mcpSignIn?: boolean; surface?: ForemanTurnSurface } = {}): string {
    const board = surface === 'board'
    const brand = brandOf(state)
    const branded = (text: string | null) => (text ? brandText(text, brand) : null)
    const blocks = [brandText(engineCharter(state.foreman.name, credits), brand), toolRules ? null : brandText(legacyEngineRules(brand, serviceTarget, board), brand), `${workspaceLine(state)} You are talking to ${state.userEmail ?? 'its owner'}.`, state.entitled ? null : noPlanNote(brand, board), languageBlock(state, { typed }), foremanProfileBlock(state), agreedPlanBlock(state), openingBlock(state, { greeting, completable: vault }), asksForAName(state) ? ASK_FOR_A_NAME_NOTE : null, vault && !toolRules ? LEGACY_VAULT_NOTE : null, vault && isMobileApp(state) ? brandText(phoneVaultNote(state, mcpSignIn), brand) : null, vault && surface === 'api' ? brandText(VAULT_OUTSIDE_THE_APP_NOTE, brand) : null, branded(checklistBlock(state.gettingStarted, { planCard, panels: board, firstCoworker: state.firstCoworker, offerDeclined: offerDeclined(state.foreman.subscriptionOffer, 'first_coworker') })), branded(subscriptionRelaunchBlock(planCard && state.subscriptionRelaunch)), `The board right now:\n\n${renderBoardMap(state.spaces, state.agents, { canCreateBox: true, hiddenBoxes: state.hiddenBoxes })}`, reachNote({ boxesLimited: !!state.isMember, held: new Set(state.permissions ?? PERMISSION_KEYS) })].filter(Boolean)
    return blocks.join('\n\n')
}
