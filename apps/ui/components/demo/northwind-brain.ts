import { DAY_MS, type BrainBox, type BrainCoworker, type BrainPageSummary, type BrainPageType, type BrainProposal, type BrainRevision, type BrainSkill, type BrainSkillRevision } from '@rerun/contracts'

import { seedCompanyBrainAction } from '@/app/api/_actions/brain-seed.actions'
import {
    confirmBrainSectionsAction,
    createBrainSkillAction,
    decideBrainProposalAction,
    deleteBrainPageAction,
    deleteBrainSkillAction,
    listBrainSkillRevisionsAction,
    listShareableSkillsAction,
    readBrainPageAction,
    readBrainRevisionAction,
    readBrainSkillRevisionAction,
    revertBrainPageAction,
    revertBrainSkillAction,
    saveBrainPageAction,
    setBrainPageAccessAction,
    setBrainPageMetaAction,
    setBrainSkillAudienceAction,
    setBrainSkillEditorsAction,
    setBrainSkillJoinLockAction,
    shareSkillToBrainAction,
    updateBrainSkillAction,
    type BrainPageInput,
    type BrainProposalEdits,
} from '@/app/api/_actions/brain.actions'
import type { BootParts } from '@/app/api/bootstrap/parts'
import { isAdminMembership } from '@/lib/auth/role-permissions'
import { brainSlugify } from '@/lib/brain/labels'
import { answering, type DemoBackend } from '@/lib/demo/backend'
import type { BrainPageDetail } from '@/lib/engine/client'
import { randomUuid } from '@/lib/random-uuid'

import { AGENTS, ago, coworkerNamed, HOUR, SESSIONS, SPACES, TEAMMATES, USER_EMAIL } from './northwind'
import { DONE } from './northwind-settings'
import { byCoworker, filesMeta } from './northwind-shared'

const ALEX = `user:${USER_EMAIL}`

const BRAIN_BOXES: BrainBox[] = SPACES.map(({ id, name }) => ({ id, name }))

type PageSeed = { slug: string; title: string; type: BrainPageType; by: string; hours: number; tags?: string[]; box?: string; content: string }

const PAGES: PageSeed[] = [
    {
        slug: 'company',
        title: 'Northwind',
        type: 'company',
        by: ALEX,
        hours: 9 * 24,
        content: `Northwind is a marketing agency of 12 people, remote across Europe. We help B2B software companies get found, trusted and chosen.

## At a glance

- Clients: 11 on a monthly retainer, among them [[brume|Brume]], [[halden|Halden]] and [[nordic-labs|Nordic Labs]]
- What we sell: [[offering|strategy, content and reporting]]
- This quarter: [[january-launch|the January retainer launch]]
`,
    },
    {
        slug: 'offering',
        title: 'What we sell',
        type: 'offering',
        by: ALEX,
        hours: 4 * 24,
        content: `One retainer, one price a month, no hourly billing.

| Plan | Price | For |
| --- | --- | --- |
| Starter | $2,400 a month | One channel |
| Growth | $4,800 a month | Content, SEO and reporting |

A client who isn't happy is refunded within 30 days: see [[refund-window|the refund window]].
`,
    },
    {
        slug: 'market',
        title: 'Our market',
        type: 'market',
        by: byCoworker('Market Watcher'),
        hours: 6 * 24,
        content: `B2B software companies of 20 to 200 people, mostly fintech, without a marketing team of their own.

## Who we meet in deals

- [[acme|Acme]], cheaper, templated work
- In-house hires, slower to start
`,
    },
    {
        slug: 'team',
        title: 'Who does what',
        type: 'team',
        by: ALEX,
        hours: 4 * 24,
        content: `- **Alex Rivera** runs the agency and signs every proposal
- **Sam Lee** leads client work and approves refunds
- **Priya Shah** leads content
- **Jordan Kim** looks after billing

We are [[hiring|hiring]] a React developer and a senior product designer.
`,
    },
    {
        slug: 'voice',
        title: 'How we write',
        type: 'voice',
        by: byCoworker('Content Marketer'),
        hours: 12 * 24,
        content: `Plain, warm and short. We write the way we talk to a client we like.

- Lead with the result, then how we got there
- One idea per paragraph
- No jargon, no hard sell, no exclamation marks
`,
    },
    {
        slug: 'priorities',
        title: 'Priorities this quarter',
        type: 'priorities',
        by: ALEX,
        hours: 20,
        content: `1. Ship [[january-launch|the January retainer launch]] on January 12
2. Win [[nordic-labs|Nordic Labs]] and keep [[brume|Brume]]
3. Bring the three pages that dropped back to the first page of Google
`,
    },
    {
        slug: 'brume',
        title: 'Brume',
        type: 'customer',
        by: byCoworker('Customer Support'),
        hours: 4,
        tags: ['client'],
        content: `Client since September, on the Growth plan. Main contact: Claire Morel.

## Now

- Asked for a $240 refund: two deliverables slipped by a week in December. Within [[refund-window|the refund window]]
- Has a proposal for the launch package, no answer for 9 days
- The follow-up is ready: [brume-follow-up.md](shared:Clients/brume-follow-up.md)
`,
    },
    {
        slug: 'halden',
        title: 'Halden',
        type: 'customer',
        by: byCoworker('Accounts Receivable'),
        hours: 20,
        tags: ['client'],
        box: 'Sales',
        content: `Client since June, on the Growth plan. Main contact: Erik Dahl. Always pays on time.

Open to an upsell: a competitor of theirs just shipped a new feature, and they want to answer it.
`,
    },
    {
        slug: 'nordic-labs',
        title: 'Nordic Labs',
        type: 'customer',
        by: byCoworker('B2B Sales Rep'),
        hours: 3,
        tags: ['client', 'pipeline'],
        box: 'Sales',
        content: `In talks for the Growth plan at $4,800 a month. Main contact: Ingrid Solberg.

- Their main worry: how long onboarding takes
- Next step: a call tomorrow at 10:00, brief in [nordic-labs-brief.md](shared:Clients/nordic-labs-brief.md)
- Their plan is on [[offering|What we sell]]
`,
    },
    {
        slug: 'acme',
        title: 'Acme',
        type: 'competitor',
        by: byCoworker('Market Watcher'),
        hours: 15 * 24,
        tags: ['competitor'],
        box: 'Sales',
        content: `The agency we meet most often in deals.

- Pro plan: $3,000 a month
- Strong on price, weak on reporting
- Clients leave them for lack of a single contact
`,
    },
    {
        slug: 'refund-window',
        title: 'Refunds within 30 days',
        type: 'decision',
        by: ALEX,
        hours: 4.5,
        tags: ['support'],
        box: 'Support',
        content: `A client can ask for a refund within **30 days** of an invoice.

- Under $100: Customer Support refunds on its own
- $100 and above: Sam or Alex approves first
`,
    },
    {
        slug: 'january-launch',
        title: 'January retainer launch',
        type: 'decision',
        by: ALEX,
        hours: 19,
        tags: ['launch'],
        box: 'Marketing',
        content: `We launch the new retainer on **January 12**. The plan is in [launch-plan.md](shared:Launch/launch-plan.md).

- The offer: [[offering|What we sell]]
- The tone: [[voice|How we write]]
- The answer to [[acme|Acme]]: one contact, one price, a report every month
`,
    },
    {
        slug: 'hiring',
        title: 'Open roles',
        type: 'note',
        by: byCoworker('Recruiter'),
        hours: 7,
        box: 'Operations',
        content: `- **React developer**: 14 applicants, 8 on the shortlist
- **Senior product designer**, remote in Europe: job post online

First calls are 30 minutes, with Alex.
`,
    },
]

const hashOf = (slug: string) => `demo-${slug}`
const linksOf = (content: string) => [...new Set([...content.matchAll(/\[\[([a-z0-9-]+)/g)].map(([, slug]) => slug))]
const boxIdOf = (name: string | undefined) => BRAIN_BOXES.find(box => box.name === name)?.id ?? null

type StoredPage = { summary: BrainPageSummary; content: string; sources: string[] }

const storedOf = ({ slug, title, type, by, hours, tags = [], box, content }: PageSeed): StoredPage => ({
    summary: { slug, title, type, hash: hashOf(slug), updatedAt: ago(hours * HOUR), updatedBy: by, tags, createdBy: by, spaceId: boxIdOf(box), access: null },
    content,
    sources: [],
})

// Like the files, the pages, the skills and the proposal keep what a visitor does until a reload.
let pages = PAGES.map(storedOf)

const storedPage = (slug: string) => pages.find(({ summary }) => summary.slug === slug)

function detailOf({ summary, content, sources }: StoredPage): BrainPageDetail {
    const { slug, title, hash, updatedBy, updatedAt } = summary
    const backlinks = pages.filter(other => other.summary.slug !== slug && linksOf(other.content).includes(slug)).map(other => ({ slug: other.summary.slug, title: other.summary.title }))
    const latest: BrainRevision = { id: `${slug}-latest`, slug, title, hash, author: updatedBy, proposalId: null, createdAt: updatedAt }
    return { page: { ...summary, content, sources, unconfirmed: [], links: linksOf(content), backlinks }, revisions: [latest] }
}

function pageOf(slug: string): BrainPageDetail | null {
    const stored = storedPage(slug)
    return stored ? detailOf(stored) : null
}

function putPage(page: StoredPage): BrainPageDetail {
    const { slug } = page.summary
    pages = storedPage(slug) ? pages.map(other => (other.summary.slug === slug ? page : other)) : [...pages, page]
    return detailOf(page)
}

function writePage(slug: string, { title, type, content, sources }: Omit<BrainPageInput, 'baseHash'>, author: string, spaceId?: string): BrainPageDetail {
    const known = storedPage(slug)?.summary
    const summary: BrainPageSummary = {
        slug,
        title,
        type,
        hash: randomUuid(),
        updatedAt: ago(0),
        updatedBy: author,
        tags: known?.tags ?? [],
        createdBy: known?.createdBy ?? author,
        spaceId: spaceId ?? known?.spaceId ?? null,
        access: known?.access ?? null,
    }
    return putPage({ summary, content, sources })
}

const UNKNOWN = { ok: false as const, error: 'Not in this demo', code: 'generic' as const }

function filePage(slug: string, patch: Partial<Pick<BrainPageSummary, 'tags' | 'spaceId' | 'access'>>) {
    const known = storedPage(slug)
    return known ? { ...DONE, value: putPage({ ...known, summary: { ...known.summary, ...patch } }) } : UNKNOWN
}

function pageAsItIs(slug: string) {
    const detail = pageOf(slug)
    return detail ? { ...DONE, detail } : { ...UNKNOWN, conflict: false }
}

function deletePage(slug: string) {
    pages = pages.filter(({ summary }) => summary.slug !== slug)
    return DONE
}

const ACME = pageOf('acme')!.page
const WATCHER = coworkerNamed('Market Watcher')

const PROPOSAL: BrainProposal = {
    id: 'proposal-acme-price',
    agentId: WATCHER.id,
    agentName: WATCHER.name,
    sessionId: SESSIONS.find(session => session.agent_id === WATCHER.id)?.id ?? '',
    slug: ACME.slug,
    mode: 'edit',
    title: ACME.title,
    headline: 'Acme cut its Pro plan by 20%',
    highlights: [{ label: 'Pro plan', before: '$3,000 a month', after: '$2,400 a month' }],
    type: ACME.type,
    content: ACME.content.replace('$3,000 a month', '$2,400 a month'),
    reason: 'Their pricing page changed this morning.',
    sources: [],
    baseHash: ACME.hash,
    tags: ACME.tags,
    status: 'proposed',
    outdated: false,
    currentContent: ACME.content,
    createdAt: ago(0.7 * HOUR),
    decidedAt: null,
    decidedBy: null,
}

let decided: Pick<BrainProposal, 'status' | 'decidedAt' | 'decidedBy'> | null = null

function proposalNow(): BrainProposal {
    const page = pageOf(PROPOSAL.slug)?.page
    return { ...PROPOSAL, outdated: !decided && page?.hash !== PROPOSAL.baseHash, currentContent: page?.content ?? null, ...decided }
}

const openProposals = () => (decided ? [] : [proposalNow()])

function decideProposal(decision: 'accept' | 'dismiss', edits: BrainProposalEdits = {}) {
    if (!decided && decision === 'accept') writePage(PROPOSAL.slug, { title: PROPOSAL.title, type: PROPOSAL.type, content: PROPOSAL.content, sources: PROPOSAL.sources, ...edits }, byCoworker(WATCHER.name))
    decided ??= { status: decision === 'accept' ? 'accepted' : 'dismissed', decidedAt: ago(0), decidedBy: ALEX }
    return { ...DONE, proposal: proposalNow() }
}

const skillOf = (slug: string, name: string, description: string, author: string, days: number, body: string): BrainSkill => ({
    slug,
    name,
    description,
    body,
    files: [],
    author,
    addedAt: ago(days * DAY_MS),
    updatedAt: ago(days * DAY_MS),
    audience: null,
    editors: [],
    joinLocked: false,
})

let skills: BrainSkill[] = [
    skillOf(
        'weekly-client-update',
        'Weekly client update',
        'Write the Friday update each client gets.',
        ALEX,
        16,
        `1. Read the client's page in the Brain and this week's work.
2. Open with the one result that matters most to them.
3. List what shipped, then what comes next week.
4. Keep it under 150 words, and ask for approval before sending.
`,
    ),
    skillOf(
        'qualify-a-lead',
        'Qualify a lead',
        'Decide whether a company fits before writing to it.',
        byCoworker('B2B Sales Rep'),
        11,
        `1. Check the size: 20 to 200 people.
2. Check the sector: B2B software, fintech first.
3. Look for a marketing team. None is a good sign.
4. Add the lead to the shared table \`leads\` with its next step.
`,
    ),
]

const skillNamed = (slug: string) => skills.find(skill => skill.slug === slug)
const skillRevision = ({ slug, author, updatedAt }: BrainSkill): BrainSkillRevision => ({ id: `${slug}-latest`, slug, hash: hashOf(slug), author, kind: 'write', createdAt: updatedAt })

function changeSkill(slug: string, patch: Partial<BrainSkill> = {}) {
    const known = skillNamed(slug)
    if (!known) return UNKNOWN
    const skill = { ...known, ...patch }
    skills = skills.map(other => (other.slug === slug ? skill : other))
    return { ...DONE, skill }
}

function createSkill({ name, description, body }: Pick<BrainSkill, 'name' | 'description' | 'body'>) {
    const slug = brainSlugify(name) || randomUuid()
    if (skillNamed(slug)) return { ok: false as const, error: `A skill named "${name}" is already in the Brain`, code: 'brainSkillExists' as const, params: { name } }
    const skill = skillOf(slug, name, description, ALEX, 0, body)
    skills = [...skills, skill]
    return { ...DONE, skill }
}

function deleteSkill(slug: string) {
    skills = skills.filter(skill => skill.slug !== slug)
    return DONE
}

const BRAIN_COWORKERS: BrainCoworker[] = AGENTS.map(({ id, name, handle, space_id }) => ({ id, name, handle, spaceId: space_id ?? '' }))

export const BRAIN_BOOT = {
    brainOverview: () => ({
        available: true,
        pages: pages.map(({ summary }) => summary),
        openProposals: openProposals().length,
        boxes: BRAIN_BOXES,
        coworkers: BRAIN_COWORKERS,
        files: filesMeta(),
        skills,
        skillsAvailable: true,
        audienceAvailable: true,
        editorsAvailable: true,
        historyAvailable: true,
        pageAccessAvailable: true,
    }),
    brainPage: slug => pageOf(slug ?? ''),
    brainProposalList: openProposals,
    brainProposals: () => openProposals().length,
    brainAccess: () => ({ members: TEAMMATES.map(({ userId, name, role }) => ({ id: userId, name, photo: null, reaches: 'all', readsAll: isAdminMembership({ role }) })) }),
} satisfies Partial<{ [K in keyof BootParts]: (id: string | null) => BootParts[K] }>

export const BRAIN_ACTIONS: DemoBackend['actions'] = [
    answering(readBrainPageAction, pageOf),
    answering(saveBrainPageAction, (slug, input, filing) => ({ ...DONE, detail: writePage(slug, input, ALEX, filing?.spaceId) })),
    answering(setBrainPageMetaAction, filePage),
    answering(setBrainPageAccessAction, (slug, access) => filePage(slug, { access })),
    answering(confirmBrainSectionsAction, pageAsItIs),
    answering(revertBrainPageAction, pageAsItIs),
    answering(deleteBrainPageAction, deletePage),
    answering(readBrainRevisionAction, slug => {
        const detail = pageOf(slug)
        return detail && { revision: detail.revisions[0], content: detail.page.content }
    }),
    answering(decideBrainProposalAction, (_id, decision, edits) => decideProposal(decision, edits)),
    answering(seedCompanyBrainAction, () => DONE),
    answering(createBrainSkillAction, createSkill),
    answering(updateBrainSkillAction, (slug, patch) => changeSkill(slug, { ...patch, updatedAt: ago(0) })),
    answering(setBrainSkillAudienceAction, (slug, audience) => changeSkill(slug, { audience })),
    answering(setBrainSkillEditorsAction, (slug, editors) => changeSkill(slug, { editors })),
    answering(setBrainSkillJoinLockAction, (slug, joinLocked) => changeSkill(slug, { joinLocked })),
    answering(revertBrainSkillAction, slug => changeSkill(slug)),
    answering(shareSkillToBrainAction, (_agentId, slug) => changeSkill(slug)),
    answering(deleteBrainSkillAction, deleteSkill),
    answering(listShareableSkillsAction, () => []),
    answering(listBrainSkillRevisionsAction, slug => skills.filter(skill => skill.slug === slug).map(skillRevision)),
    answering(readBrainSkillRevisionAction, slug => {
        const skill = skillNamed(slug)
        return skill ? { revision: skillRevision(skill), description: skill.description, body: skill.body, files: [], restorable: true } : null
    }),
]
