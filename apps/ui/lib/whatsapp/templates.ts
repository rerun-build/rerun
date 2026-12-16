// One builder per WhatsApp template, each owning the variables its Bird template declares. A
// template is authored and approved in Bird: the slug, the named body variables and the single URL
// button below have to match it exactly, or Bird refuses the send with a parameter mismatch.

export const WHATSAPP_LANGUAGES = ['en', 'fr', 'pt-BR'] as const
export type WhatsAppLanguage = (typeof WHATSAPP_LANGUAGES)[number]

export type WhatsAppCategory = 'marketing' | 'utility'

// `languages` lists the languages each template is approved in on Bird, and nothing more: a send in
// any other language falls back to English on Bird's side, and the variables written in the
// person's language would then sit inside an English message. Adding a language here is the step
// that follows its approval in Bird.
export const WHATSAPP_TEMPLATES = {
    access_ends_recap: { slug: 'rerun_access_ends_coworker', category: 'marketing', languages: ['en'] },
    access_ends_help: { slug: 'rerun_access_ends_help', category: 'marketing', languages: ['en'] },
    payment_failed: { slug: 'rerun_payment_failed', category: 'utility', languages: ['en'] },
    trial_first_job_done: { slug: 'rerun_trial_first_job_done', category: 'marketing', languages: ['en'] },
    trial_morning_report: { slug: 'rerun_trial_morning_report', category: 'marketing', languages: ['en'] },
    trial_no_first_job: { slug: 'rerun_trial_no_first_job', category: 'marketing', languages: ['en'] },
    trial_idea_for_you: { slug: 'rerun_trial_idea_for_you', category: 'marketing', languages: ['en'] },
    trial_anything_blocking: { slug: 'rerun_trial_anything_blocking', category: 'marketing', languages: ['en'] },
    trial_needs_your_ok: { slug: 'rerun_trial_needs_your_ok', category: 'marketing', languages: ['en'] },
    trial_week_recap: { slug: 'rerun_trial_week_recap', category: 'marketing', languages: ['en'] },
    // The three actions that make a trial pay off, each worth a trial day. Written for Bird in en, fr
    // and pt-BR (.context of RER-1079), not approved yet: nothing sends them until a language is.
    trial_connect_ai: { slug: 'rerun_trial_connect_ai', category: 'marketing', languages: [] },
    trial_connect_channels: { slug: 'rerun_trial_connect_channels', category: 'marketing', languages: [] },
    trial_invite_team: { slug: 'rerun_trial_invite_team', category: 'marketing', languages: [] },
    // The offer of the last day, in place of the recap. Not approved yet either.
    trial_more_time: { slug: 'rerun_trial_more_time', category: 'marketing', languages: [] },
} as const satisfies Record<string, { slug: string; category: WhatsAppCategory; languages: readonly WhatsAppLanguage[] }>

// A template sends once Bird has approved it in at least one language.
export function isTemplateApproved(key: WhatsAppTemplateKey): boolean {
    return WHATSAPP_TEMPLATES[key].languages.length > 0
}

export type WhatsAppTemplateKey = keyof typeof WHATSAPP_TEMPLATES
export const WHATSAPP_TEMPLATE_KEYS = Object.keys(WHATSAPP_TEMPLATES) as WhatsAppTemplateKey[]

export type WhatsAppParameter = { type: 'text'; text: string; name?: string } | { type: 'image'; url: string }
export type WhatsAppComponent = { type: 'header' | 'body' | 'button'; parameters: WhatsAppParameter[] }

export type WhatsAppMessage = {
    key: WhatsAppTemplateKey
    slug: string
    category: WhatsAppCategory
    language: WhatsAppLanguage
    components: WhatsAppComponent[]
}

const MAX_PARAMETER_LENGTH = 300

// Meta refuses a variable holding a line break, a tab or a run of spaces, and the values here are
// written by agents and users.
function inline(value: string): string {
    const flat = value.replace(/\s+/g, ' ').trim()
    return flat.length > MAX_PARAMETER_LENGTH ? `${flat.slice(0, MAX_PARAMETER_LENGTH - 1).trimEnd()}…` : flat
}

type Parts = { language?: WhatsAppLanguage; imageUrl?: string; body?: Record<string, string>; path: string }

// Every visit a message brings back is told apart in PostHog by these two, read off `$current_url`.
// A `ref` the caller already set (the admin test sends) is kept.
function trackedPath(path: string, key: WhatsAppTemplateKey): string {
    const [pathname, query = ''] = path.replace(/^\/+/, '').split('?')
    const params = new URLSearchParams(query)
    if (!params.has('ref')) params.set('ref', 'whatsapp')
    params.set('wa', key)
    return `${pathname}?${params}`
}

// Every template ends on one button whose URL is `https://app.rerun.build/{{1}}`, so the variable is
// a path without its leading slash.
function build(key: WhatsAppTemplateKey, { language = 'en', imageUrl, body, path }: Parts): WhatsAppMessage {
    const components: WhatsAppComponent[] = []
    if (imageUrl) components.push({ type: 'header', parameters: [{ type: 'image', url: imageUrl }] })
    if (body) components.push({ type: 'body', parameters: Object.entries(body).map(([name, text]) => ({ type: 'text', name, text: inline(text) })) })
    components.push({ type: 'button', parameters: [{ type: 'text', text: trackedPath(path, key) }] })
    const { slug, category } = WHATSAPP_TEMPLATES[key]
    return { key, slug, category, language: templateLanguage(key, language), components }
}

// The words a message slots in when it has nothing of the person's own to say, in each language a
// template can be approved in.
type FallbackWords = { greeting: string; yourCoworkers: string; and: string; others: (count: number) => string; yourBusiness: string; neverChatted: string; aWorkTool: string; aWorkAction: string }

const FALLBACK_WORDS: Record<WhatsAppLanguage, FallbackWords> = {
    en: {
        greeting: 'Hey',
        yourCoworkers: 'your coworkers',
        and: 'and',
        others: count => `${count} ${count === 1 ? 'other' : 'others'}`,
        yourBusiness: 'your business',
        neverChatted: 'you signed up',
        aWorkTool: 'LinkedIn and WhatsApp',
        aWorkAction: 'prospect and answer your messages',
    },
    fr: {
        greeting: 'Salut',
        yourCoworkers: 'tes coworkers',
        and: 'et',
        others: count => `${count} ${count === 1 ? 'autre' : 'autres'}`,
        yourBusiness: 'ton entreprise',
        neverChatted: 'ton inscription',
        aWorkTool: 'LinkedIn et WhatsApp',
        aWorkAction: 'prospecter et répondre à tes messages',
    },
    'pt-BR': {
        greeting: 'Oi',
        yourCoworkers: 'seus coworkers',
        and: 'e',
        others: count => `${count} ${count === 1 ? 'outro' : 'outros'}`,
        yourBusiness: 'sua empresa',
        neverChatted: 'seu cadastro',
        aWorkTool: 'LinkedIn e WhatsApp',
        aWorkAction: 'prospectar e responder às suas mensagens',
    },
}

export function fallbackWords(language: WhatsAppLanguage) {
    return FALLBACK_WORDS[language]
}

// Every message of the trial and the access-ending recap speak as a coworker, and open on the
// person's first name. Without one, the greeting reads right at the head of each of their hooks.
function greeting(firstName: string | null, language: WhatsAppLanguage): string {
    return firstName?.trim() || FALLBACK_WORDS[language].greeting
}

type CoworkerVoice = { imageUrl: string; firstName: string | null; path: string; language?: WhatsAppLanguage }

function voiced(key: WhatsAppTemplateKey, input: CoworkerVoice, body: Record<string, string>): WhatsAppMessage {
    const language = templateLanguage(key, input.language ?? 'en')
    return build(key, { language, imageUrl: input.imageUrl, body: { first_name: greeting(input.firstName, language), ...body }, path: input.path })
}

export function accessEndsRecapMessage(input: CoworkerVoice & { taskCount: number }): WhatsAppMessage {
    return voiced('access_ends_recap', input, { task_count: String(input.taskCount) })
}

export function accessEndsHelpMessage(input: { imageUrl: string; path: string; language?: WhatsAppLanguage }): WhatsAppMessage {
    return build('access_ends_help', { language: input.language, imageUrl: input.imageUrl, path: input.path })
}

export function paymentFailedMessage(input: { imageUrl: string; team: string; path: string; language?: WhatsAppLanguage }): WhatsAppMessage {
    return build('payment_failed', { language: input.language, imageUrl: input.imageUrl, body: { team: input.team }, path: input.path })
}

export function trialFirstJobDoneMessage(input: CoworkerVoice & { result: string }): WhatsAppMessage {
    return voiced('trial_first_job_done', input, { result: input.result })
}

export function trialMorningReportMessage(input: CoworkerVoice & { result: string; teaser: string }): WhatsAppMessage {
    return voiced('trial_morning_report', input, { result: input.result, teaser: input.teaser })
}

export function trialNoFirstJobMessage(input: CoworkerVoice & { coworker: string }): WhatsAppMessage {
    return voiced('trial_no_first_job', input, { coworker: input.coworker })
}

export function trialIdeaForYouMessage(input: CoworkerVoice & { company: string; idea: string }): WhatsAppMessage {
    return voiced('trial_idea_for_you', input, { company: input.company, idea: input.idea })
}

export function trialAnythingBlockingMessage(input: CoworkerVoice & { lastDay: string }): WhatsAppMessage {
    return voiced('trial_anything_blocking', input, { last_day: input.lastDay })
}

export function trialNeedsYourOkMessage(input: CoworkerVoice & { action: string }): WhatsAppMessage {
    return voiced('trial_needs_your_ok', input, { action: input.action })
}

// The three nudges of the first trial days speak for the product, not as a coworker: no name to
// open on, only the tool and what it would do in the second one.
type TrialNudge = { imageUrl: string; path: string; language?: WhatsAppLanguage }

function nudge(key: WhatsAppTemplateKey, input: TrialNudge, body?: Record<string, string>): WhatsAppMessage {
    return build(key, { language: templateLanguage(key, input.language ?? 'en'), imageUrl: input.imageUrl, body, path: input.path })
}

export function trialConnectAiMessage(input: TrialNudge): WhatsAppMessage {
    return nudge('trial_connect_ai', input)
}

export function trialConnectChannelsMessage(input: TrialNudge & { tool: string; action: string }): WhatsAppMessage {
    return nudge('trial_connect_channels', input, { tool: input.tool, action: input.action })
}

export function trialInviteTeamMessage(input: TrialNudge): WhatsAppMessage {
    return nudge('trial_invite_team', input)
}

// `path` is the signed link that adds the days: one tap, no sign-in.
export function trialMoreTimeMessage(input: CoworkerVoice & { coworker: string }): WhatsAppMessage {
    return voiced('trial_more_time', input, { coworker: input.coworker })
}

export function trialWeekRecapMessage(input: CoworkerVoice & { taskCount: number }): WhatsAppMessage {
    return voiced('trial_week_recap', input, { task_count: String(input.taskCount) })
}

// How a message names the coworkers of a workspace. Two by name at most: a variable is one line of
// a phone screen, and a team of nine would fill the message with its roster.
export function teamLabel(names: string[], language: WhatsAppLanguage = 'en'): string {
    const words = FALLBACK_WORDS[language]
    if (names.length === 0) return words.yourCoworkers
    if (names.length <= 2) return names.join(` ${words.and} `)
    return `${names[0]}, ${names[1]} ${words.and} ${words.others(names.length - 2)}`
}

export function whatsappLanguage(locale: string | null | undefined): WhatsAppLanguage {
    const language = locale?.toLowerCase().split(/[-_]/)[0]
    if (language === 'fr') return 'fr'
    if (language === 'pt') return 'pt-BR'
    return 'en'
}

// The language a message is written in: the person's own when its template is approved in it on
// Bird, English otherwise. Every variable of the message is then written in that same language.
export function templateLanguage(key: WhatsAppTemplateKey, preferred: WhatsAppLanguage): WhatsAppLanguage {
    const approved: readonly WhatsAppLanguage[] = WHATSAPP_TEMPLATES[key].languages
    return approved.includes(preferred) ? preferred : 'en'
}

// Dates and weekdays a message carries, written the way its language writes them.
export function whatsappIntlLocale(language: WhatsAppLanguage): string {
    return language === 'en' ? 'en-US' : language
}
