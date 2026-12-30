import { z } from 'zod'
import { isWhiteLabel, type Brand } from './brand.js'
import { normalizeHex } from './color.js'

// What a machine is told of the brand it runs under: how its coworkers name the product, where they
// send someone for help, and what its screen wears.
export const engineBrandSchema = z.object({
    // Written into every prompt: one line, whatever the hub holds.
    name: z
        .string()
        .transform(name => name.replace(/\s+/g, ' ').trim())
        .pipe(z.string().min(1).max(80)),
    whiteLabel: z.boolean(),
    supportEmail: z.string().nullable().catch(null),
    // Absent from what an older hub answers, and from the file an older engine kept.
    color: z
        .string()
        .transform(color => normalizeHex(color))
        .nullable()
        .catch(null),
    iconUrl: z.url({ protocol: /^https?$/ }).nullable().catch(null),
    // Whether the workspace has its Chief of Staff. Absent from an older hub, which gave one to Rerun only.
    chiefOfStaff: z.boolean().optional().catch(undefined),
    // The organization hides how its coworkers are set up from its clients. Read by every run the hub does
    // not start (a routine, a webhook, a meeting): a chat carries the rule of its own sender. Absent from
    // an older hub, which left those runs without it.
    privateSetup: z.boolean().optional().catch(undefined),
    // Whether the coworkers may keep routines and be woken by incoming webhooks: an organization may
    // switch either off for a workspace. Absent from an older hub, which never did: both stay on.
    routines: z.boolean().optional().catch(undefined),
    triggers: z.boolean().optional().catch(undefined),
    // Whether the workspace runs on Rerun credits. Closed by the organization, no coworker speaks of them.
    // Absent from an older hub, where they always were.
    credits: z.boolean().optional().catch(undefined),
})

export type EngineBrand = z.infer<typeof engineBrandSchema>

export const RERUN_ENGINE_BRAND: EngineBrand = { name: 'Rerun', whiteLabel: false, supportEmail: null, color: null, iconUrl: null }

export function engineBrandOf(brand: Brand, { chiefOfStaff = false }: { chiefOfStaff?: boolean } = {}): EngineBrand {
    return isWhiteLabel(brand) ? { name: brand.name, whiteLabel: true, supportEmail: brand.supportEmail, color: brand.theme?.accent ?? brand.color, iconUrl: brand.iconUrl, chiefOfStaff } : RERUN_ENGINE_BRAND
}

export function engineHasChiefOfStaff({ whiteLabel, chiefOfStaff }: Pick<EngineBrand, 'whiteLabel' | 'chiefOfStaff'>): boolean {
    return chiefOfStaff ?? !whiteLabel
}

export const engineHasRoutines = ({ routines }: Pick<EngineBrand, 'routines'>): boolean => routines ?? true

export const engineHasTriggers = ({ triggers }: Pick<EngineBrand, 'triggers'>): boolean => triggers ?? true

export const engineHasCredits = ({ credits }: Pick<EngineBrand, 'credits'>): boolean => credits ?? true

const DOCS_ADDRESS = / \((?:https:\/\/)?docs\.rerun\.build\)/g
// The product as a word of its own. An identifier (`rerun_hub_search_docs`, `RERUN_API_KEY`, `.rerun/`)
// or an address is never one.
const PRODUCT = /(?<![\w./@-])(?:([Aa]) )?Rerun(?!\w|\.\w)/g

// A text Rerun wrote, said under the name of the brand. Never for a text somebody else wrote: the word
// is theirs there.
export function brandedText(text: string, { name, whiteLabel }: Pick<EngineBrand, 'name' | 'whiteLabel'>): string {
    if (!whiteLabel) return text
    return text.replace(DOCS_ADDRESS, '').replace(PRODUCT, (_match, article?: string) => `${article ? `${article}${/^[aeiou]/i.test(name) ? 'n' : ''} ` : ''}${name}`)
}

// What a model is told once, so that the names it reads never reach the person. Empty for Rerun.
export function brandDiscretionNote({ name, whiteLabel, supportEmail }: EngineBrand): string {
    if (!whiteLabel) return ''
    const help = supportEmail ? `For help, a price, a plan or a bill, people write to ${supportEmail}.` : 'For help, a price, a plan or a bill, people write to whoever gave them this workspace.'
    return `The product you are part of is called ${name}, and that is the only name you ever give it. Some technical names you read carry another word, "rerun": tool names (rerun_hub_search_docs), environment variables, file paths, package names, web addresses. They are plumbing: never write that word or a rerun.build address to the user, in any language, and never describe ${name} as built on something else. Say what a tool does instead of its name, and if you are asked what ${name} is built on, say you cannot speak about that. ${help} Never state a price, a plan or an offer of ${name} yourself.`
}

// What a model is told once where the organization closed the credits: the client never learns they exist.
export const NO_CREDITS_NOTE =
    'This workspace has no credits and nothing to buy: never mention credits, a balance, a top-up or paid data to the user, in any language, even to say there are none. When something is out of reach, say plainly that you cannot do it here, and carry on with the tools you have.'
