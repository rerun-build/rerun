// Kept in step with `COMPARE_SLUGS` in cloud/apps/landing/lib/compare/paths.ts: the slug is the
// public URL of the page the card is shared for. A mark that is already an app icon fills its tile,
// a bare glyph sits inside it.
export type CompareOgCompetitor = { slug: string; title: string; mark: string; glyph?: boolean }

const mark = (file: string) => `/og/competitors/${file}`

export const COMPARE_OG_COMPETITORS: CompareOgCompetitor[] = [
    { slug: 'rerun-vs-grok-bot', title: 'Grok Bot', mark: mark('grok-bot.png') },
    { slug: 'rerun-vs-duet', title: 'Claude Duet', mark: mark('claude.svg'), glyph: true },
    { slug: 'rerun-vs-dots', title: 'ChatGPT Dots', mark: mark('chatgpt.png') },
    { slug: 'rerun-vs-openclaw', title: 'OpenClaw', mark: mark('openclaw.svg'), glyph: true },
    { slug: 'rerun-vs-hermes-agent', title: 'Hermes Agent', mark: mark('hermes.png') },
    { slug: 'rerun-vs-paperclip', title: 'Paperclip', mark: mark('paperclip.svg') },
    { slug: 'rerun-vs-mausbot', title: 'MausBot', mark: mark('mausbot.png') },
    { slug: 'rerun-vs-openbot', title: 'OpenBot', mark: mark('openbot.png') },
    { slug: 'rerun-vs-rakazo', title: 'Rakazo', mark: mark('rakazo.png') },
    { slug: 'rerun-vs-n8n', title: 'n8n', mark: mark('n8n.svg'), glyph: true },
]

export function compareOgCompetitor(slug: string): CompareOgCompetitor | null {
    return COMPARE_OG_COMPETITORS.find(competitor => competitor.slug === slug) ?? null
}
