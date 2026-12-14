import type { SectorId } from './sectors'

// The tools the sign-up asks about ("Which tools do you use?"), drawn from the icons the app serves
// itself: nobody is signed in yet, so nothing is fetched. `tone` whitens a mark too dark for a dark
// surface. The answer is kept as slugs in `answers.tools`, in the order of this list.
export const WORK_TOOLS = [
    { slug: 'gmail', name: 'Gmail', file: 'gmail.svg', category: 'productivity' },
    { slug: 'whatsapp', name: 'WhatsApp', file: 'whatsapp.svg', category: 'productivity' },
    { slug: 'linkedin', name: 'LinkedIn', file: 'linkedin.svg', category: 'marketing' },
    { slug: 'slack', name: 'Slack', file: 'slack.png', category: 'productivity' },
    { slug: 'notion', name: 'Notion', file: 'notion.svg?tone=dark', category: 'productivity' },
    { slug: 'google-calendar', name: 'Google Calendar', file: 'google-calendar.svg', category: 'productivity' },
    { slug: 'google-sheets', name: 'Google Sheets', file: 'google-sheets.svg', category: 'productivity' },
    { slug: 'hubspot', name: 'HubSpot', file: 'hubspot.svg', category: 'crm' },
    { slug: 'pipedrive', name: 'Pipedrive', file: 'pipedrive.png', category: 'crm' },
    { slug: 'instagram', name: 'Instagram', file: 'instagram.svg', category: 'marketing' },
    { slug: 'mailchimp', name: 'Mailchimp', file: 'mailchimp.svg', category: 'marketing' },
    { slug: 'shopify', name: 'Shopify', file: 'shopify.svg', category: 'ecommerce' },
    { slug: 'stripe', name: 'Stripe', file: 'stripe.svg', category: 'payments' },
    { slug: 'ahrefs', name: 'Ahrefs', file: 'ahrefs.png', category: 'seo' },
    { slug: 'github', name: 'GitHub', file: 'github.svg?tone=dark', category: 'dev' },
] as const

export type WorkToolSlug = (typeof WORK_TOOLS)[number]['slug']

const SLUGS = new Set<string>(WORK_TOOLS.map(tool => tool.slug))

// What a line of work most often runs on, checked before anyone answers: a guess they untick.
export const SECTOR_TOOLS: Record<SectorId, WorkToolSlug[]> = {
    freelance: ['gmail', 'notion', 'google-calendar'],
    agency: ['gmail', 'slack', 'linkedin', 'notion'],
    consulting: ['gmail', 'linkedin', 'google-calendar', 'notion'],
    creators: ['instagram', 'linkedin', 'gmail'],
    ecommerce: ['shopify', 'instagram', 'gmail', 'stripe'],
    saas: ['slack', 'github', 'hubspot', 'notion'],
    sales: ['linkedin', 'hubspot', 'gmail', 'pipedrive'],
    'real-estate': ['whatsapp', 'gmail', 'google-calendar'],
    legal: ['gmail', 'google-calendar'],
    finance: ['gmail', 'google-sheets', 'stripe'],
    recruiting: ['linkedin', 'gmail', 'google-calendar'],
    health: ['whatsapp', 'gmail', 'google-calendar'],
    education: ['gmail', 'google-calendar'],
    hospitality: ['whatsapp', 'instagram'],
    trades: ['whatsapp', 'gmail'],
    nonprofit: ['gmail', 'mailchimp'],
    personal: ['gmail', 'whatsapp', 'google-calendar'],
    student: ['gmail', 'notion'],
}

// Only the tools of the list, each once, in the list's order: what a request may write.
export function cleanWorkTools(slugs: readonly string[]): WorkToolSlug[] {
    const picked = new Set(slugs.filter(slug => SLUGS.has(slug)))
    return WORK_TOOLS.filter(tool => picked.has(tool.slug)).map(tool => tool.slug)
}

export function workToolName(slug: string): string | null {
    return WORK_TOOLS.find(tool => tool.slug === slug)?.name ?? null
}

// The name of the first tool an onboarding answer ticked, read off the raw answers.
export function firstWorkTool(answers: unknown): string | null {
    const tools = (answers as { tools?: unknown } | null)?.tools
    const first = Array.isArray(tools) ? cleanWorkTools(tools.filter((slug): slug is string => typeof slug === 'string'))[0] : undefined
    return first ? workToolName(first) : null
}
