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
    // The three actions that make a trial pay off, each worth a trial day. Written for Bird in en, fr
    // and pt-BR (.context of RER-1079), not approved yet: nothing sends them until a language is.
    trial_connect_ai: { slug: 'rerun_trial_connect_ai', category: 'marketing', languages: [] },
    trial_connect_channels: { slug: 'rerun_trial_connect_channels', category: 'marketing', languages: [] },
    trial_invite_team: { slug: 'rerun_trial_invite_team', category: 'marketing', languages: [] },
    // The link to the mobile app on day 3, for someone who does not have it. Not approved yet either.
    trial_mobile_app: { slug: 'rerun_trial_mobile_app', category: 'marketing', languages: [] },
    // The offer of the last day, to someone who kept coming back, and to someone who tried and has
    // not seen enough yet. Not approved yet either.
    trial_more_time: { slug: 'rerun_trial_more_time', category: 'marketing', languages: [] },
    trial_more_time_light: { slug: 'rerun_trial_more_time_low', category: 'marketing', languages: [] },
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
type FallbackWords = { greeting: string; yourBusiness: string; aWorkTool: string; aWorkAction: string }

const FALLBACK_WORDS: Record<WhatsAppLanguage, FallbackWords> = {
    en: {
        greeting: 'Hey',
        yourBusiness: 'your business',
        aWorkTool: 'LinkedIn and WhatsApp',
        aWorkAction: 'prospect and answer your messages',
    },
    fr: {
        greeting: 'Salut',
        yourBusiness: 'ton entreprise',
        aWorkTool: 'LinkedIn et WhatsApp',
        aWorkAction: 'prospecter et répondre à tes messages',
    },
    'pt-BR': {
        greeting: 'Oi',
        yourBusiness: 'sua empresa',
        aWorkTool: 'LinkedIn e WhatsApp',
        aWorkAction: 'prospectar e responder às suas mensagens',
    },
}

export function fallbackWords(language: WhatsAppLanguage) {
    return FALLBACK_WORDS[language]
}

// The offer of the last day speaks as a coworker, and opens on the person's first name, or on a
// greeting without one.
function greeting(firstName: string | null, language: WhatsAppLanguage): string {
    return firstName?.trim() || FALLBACK_WORDS[language].greeting
}

type CoworkerVoice = { imageUrl: string; firstName: string | null; path: string; language?: WhatsAppLanguage }

function voiced(key: WhatsAppTemplateKey, input: CoworkerVoice, body: Record<string, string>): WhatsAppMessage {
    const language = templateLanguage(key, input.language ?? 'en')
    return build(key, { language, imageUrl: input.imageUrl, body: { first_name: greeting(input.firstName, language), ...body }, path: input.path })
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

// `path` opens the store of the phone that taps it (app/get-app).
export function trialMobileAppMessage(input: CoworkerVoice): WhatsAppMessage {
    return voiced('trial_mobile_app', input, {})
}

// `path` is the signed link that adds the days: one tap, no sign-in.
export function trialMoreTimeMessage(input: CoworkerVoice & { coworker: string }): WhatsAppMessage {
    return voiced('trial_more_time', input, { coworker: input.coworker })
}

// Speaks for the product, like the nudges: no name to open on.
export function trialMoreTimeLightMessage(input: TrialNudge): WhatsAppMessage {
    return nudge('trial_more_time_light', input)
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
