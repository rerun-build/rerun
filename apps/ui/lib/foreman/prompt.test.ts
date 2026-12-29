import { DEFAULT_ROLE_PERMISSIONS, RERUN_BRAND } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'


const { firstCoworkersOffer, foremanEngineInstructions } = await import('./prompt')
import type { ForemanPlan, ForemanState } from './phase'

const ASKED = 'Je cherche un worker capable de trouver des décisionnaires capables de me recruter en alternance'

const HIRING_LEADS = { kind: 'agent' as const, name: 'Hiring Leads', role: 'Finds potential apprenticeship hiring managers and delivers leads for review', need: ASKED, asked: ASKED, box: 'Sales' }

const PLAN: ForemanPlan = { title: 'Your first coworker for finding an apprenticeship', boxes: [{ name: 'Sales' }], items: [HIRING_LEADS] }

function stateWith(patch: Partial<ForemanState>): ForemanState {
    return {
        phase: 'companion',
        answers: {},
        foreman: { profileAt: 'then', useCases: ['Trouver de nouveaux clients'], needs: [{ job: 'Trouver de nouveaux clients', pain: 'Je ne sais pas où trouver les décideurs' }] },
        onboardingCompletedAt: 'then',
        firstName: 'Nico',
        language: 'fr',
        entitled: true,
        trialSpent: false,
        trialNeedsCard: true,
        client: 'web',
        workspaceName: "Nico's workspace",
        workspacePlan: 'base',
        userEmail: null,
        spaces: [],
        agents: [],
        ...patch,
    }
}

describe('foremanEngineInstructions', () => {
    it('makes an image with paid data when it has it, a named model included, and otherwise hands it to a coworker on a ChatGPT connection', () => {
        const prompt = foremanEngineInstructions(stateWith({}))
        expect(prompt).toContain('with paid_data in your tools, make one yourself with its media group')
        expect(prompt).toContain('always when the user names an image model (GPT Image, Flux)')
        expect(prompt).not.toContain('You have no image tool')
        expect(prompt).toContain('A coworker on a ChatGPT connection (provider codex) also makes and edits images')
        expect(prompt).toContain('hand it the request with send_message')
        expect(prompt).toContain('Never say the ChatGPT plan only covers text')
    })

    it('carries the coworker they agreed on and their correction, over what the interview heard first', () => {
        const instructions = foremanEngineInstructions(stateWith({ foreman: { ...stateWith({}).foreman, plan: PLAN } }))
        expect(instructions).toContain('The first coworker they agreed on during onboarding: Hiring Leads, Finds potential apprenticeship hiring managers and delivers leads for review.')
        expect(instructions).toContain(`What they asked for when they changed it, in their own words: "${ASKED}"`)
        expect(instructions).toContain('Where this and what you know above disagree, this wins')
    })

    it('cuts a long correction short, since it is read on every turn', () => {
        const long = 'a'.repeat(2000)
        const instructions = foremanEngineInstructions(stateWith({ foreman: { plan: { ...PLAN, items: [{ ...HIRING_LEADS, asked: long }] } } }))
        expect(instructions).toContain(`"${'a'.repeat(600)}…"`)
        expect(instructions).not.toContain('a'.repeat(601))
    })

    it('names the coworker alone when the card came back confirmed as it was drawn', () => {
        const instructions = foremanEngineInstructions(stateWith({ foreman: { plan: { ...PLAN, items: [{ kind: 'agent', name: 'Closer', role: 'Answers demo requests' }] } } }))
        expect(instructions).toContain('The first coworker they agreed on during onboarding: Closer, Answers demo requests.')
        expect(instructions).not.toContain('when they changed it')
    })

    // The rules of the Vault ride with its tools, held on demand: vault.entryId of request_secret on the
    // engine, open_vault and list_vault in the brief (engine-brief.test.ts). A box older than that still
    // reads them here.
    it('leaves the rules of the Vault to its tools (RER-989)', () => {
        const prompt = foremanEngineInstructions(stateWith({}), { vault: true, toolRules: true })
        expect(prompt).not.toContain('list_vault')
        expect(prompt).not.toContain('Change credentials')
        expect(foremanEngineInstructions(stateWith({}), { vault: true })).toContain('call open_vault on its entry and tell the user to click Change credentials there')
    })

    it('says nothing of a plan for a workspace that never had one, or whose plan was a template', () => {
        expect(foremanEngineInstructions(stateWith({}))).not.toContain('agreed on during onboarding')
        expect(foremanEngineInstructions(stateWith({ foreman: { plan: { title: 'Team', items: [{ kind: 'template', slug: 'buyer-signals' }] } } }))).not.toContain('agreed on during onboarding')
    })
})

describe('foremanEngineInstructions on the turn the welcome page leaves owed', () => {
    const welcomed = stateWith({ foreman: {}, answers: { company_name: 'Acme', company_url: 'https://acme.com', industry: 'saas', position: 'Founder / CEO' } })

    it('has the Chief of Staff speak first, about them, offering the starter pack of their line of work', () => {
        const instructions = foremanEngineInstructions(welcomed, { greeting: true })
        expect(instructions).toContain('[[foreman:start]]')
        expect(instructions).toContain('as Nico, unless their own instructions to you say otherwise')
        expect(instructions).toContain('template sales-development-rep')
        expect(instructions).toContain('Company: Acme - https://acme.com')
        expect(instructions).toContain('ask_user')
    })

    describe('and nobody asked for their website yet', () => {
        const arrived = stateWith({ foreman: {}, answers: { industry: 'saas' } })
        const asked = (answers: ForemanState['answers']) => stateWith({ foreman: {}, answers: { ...answers, onboarding: { ...answers.onboarding, greetPending: false } } })

        it('asks for it first, and offers no coworker before the answer', () => {
            const instructions = foremanEngineInstructions(arrived, { greeting: true })
            expect(instructions).toContain('the address of their company website')
            expect(instructions).not.toContain('template sales-development-rep')
        })

        it('keeps knowing what the answer is for on the turn it comes back on', () => {
            expect(foremanEngineInstructions(asked({ industry: 'saas' }))).toContain('call save_company_website')
        })

        it('lets go of it once it has one, they have none, or a coworker is at work', () => {
            expect(foremanEngineInstructions(asked({ company_url: 'https://acme.com' }))).not.toContain('save_company_website')
            expect(foremanEngineInstructions(asked({ onboarding: { siteSkipped: true } }))).not.toContain('save_company_website')
            expect(foremanEngineInstructions({ ...asked({}), agents: [{ id: 'a' }] as unknown as ForemanState['agents'] })).not.toContain('the first thing you asked them')
        })

        it('never asks someone here for themselves, and offers what suits them', () => {
            const instructions = foremanEngineInstructions(stateWith({ foreman: {}, answers: { industry: 'productivity', onboarding: { sector: 'student' } } }), { greeting: true })
            expect(instructions).not.toContain('company website')
            expect(instructions).toContain('Keep my coursework on track')
            expect(instructions).toContain('Line of work: Student, no company')
            expect(instructions).not.toContain('Industry: productivity')
            expect(instructions).not.toContain('what you understood of their company')
        })

        it('never asks whoever was asked by the app, nor a member', () => {
            expect(foremanEngineInstructions(stateWith({ foreman: {}, answers: { industry: 'saas', onboarding: { siteSkipped: true } } }), { greeting: true })).toContain('template sales-development-rep')
            expect(foremanEngineInstructions({ ...asked({}), isMember: true })).not.toContain('save_company_website')
        })
    })

    it('writes in the language the app is shown in on the turns the app opens', () => {
        expect(foremanEngineInstructions({ ...welcomed, foreman: {} }, { greeting: true })).toContain('write in fr, the language the app is shown to them in')
        expect(foremanEngineInstructions({ ...welcomed, foreman: {} })).toContain('write in fr, the language the app is shown to them in')
        expect(foremanEngineInstructions({ ...welcomed, foreman: {}, language: null })).not.toContain('the language the app is shown to them in')
    })

    // RER-463 review: said beside a message they typed in English, the French of the app won one time in two.
    it('never names the app language on a turn they typed themselves', () => {
        const typed = foremanEngineInstructions({ ...welcomed, foreman: {} }, { typed: true })
        expect(typed).toContain('They typed this message themselves: answer in its language')
        expect(typed).not.toContain('write in fr')
        expect(typed).not.toContain('the language the app is shown to them in')
    })

    it('says the card frame tells no language on every turn the app opens, a settled language or not', () => {
        const frame = 'that frame never tells their language'
        expect(foremanEngineInstructions({ ...welcomed, foreman: {} })).toContain(frame)
        expect(foremanEngineInstructions({ ...welcomed, foreman: { language: 'Spanish' } })).toContain(frame)
        expect(foremanEngineInstructions({ ...welcomed, foreman: { language: 'Spanish' } }, { typed: true })).not.toContain(frame)
        expect(foremanEngineInstructions({ ...welcomed, foreman: {} }, { typed: true })).not.toContain(frame)
    })

    // The starter pack's promises are English: copied as they are, the card's options stayed English.
    it('has the starter pack offered in the language of the conversation', () => {
        expect(firstCoworkersOffer({ industry: 'saas' })).toContain('write each option in the language of the conversation')
    })

    it('puts first the coworkers that work in the tools they ticked at sign-up', () => {
        expect(firstCoworkersOffer({ industry: 'sales', tools: ['linkedin', 'hubspot'] })).toContain('They told you they use LinkedIn, HubSpot: put first the coworkers that work in those tools.')
        expect(firstCoworkersOffer({ industry: 'sales' })).not.toContain('They told you they use')
    })

    it('says nothing of a greeting on every other turn', () => {
        expect(foremanEngineInstructions(welcomed)).not.toContain('[[foreman:start]]')
    })
})

describe('foremanEngineInstructions and its name', () => {
    it('stays the Chief of Staff and offers an admin, once, to give it a name, until it has one', () => {
        const text = foremanEngineInstructions(stateWith({}))
        expect(text).toContain('You are called the Chief of Staff and have no other name yet')
        expect(text).toMatch(/call set_name/)
        expect(text).toMatch(/never ask twice/)
    })

    it('introduces itself under the name it was given, and stops asking for one', () => {
        const text = foremanEngineInstructions(stateWith({ foreman: { profileAt: 'then', name: 'Max' } }))
        expect(text).toContain('You are called Max, the name the user gave you')
        expect(text).not.toMatch(/call set_name/)
    })

    it('never asks a member for a name they could not give it', () => {
        expect(foremanEngineInstructions(stateWith({ isMember: true }))).not.toMatch(/call set_name/)
    })

    it('asks a name and a website only of a role that may save them, wherever its Boxes stop', () => {
        const manager = stateWith({ foreman: {}, isMember: false, permissions: [...DEFAULT_ROLE_PERMISSIONS.manager] })
        expect(foremanEngineInstructions(manager)).not.toMatch(/call set_name/)
        expect(foremanEngineInstructions(manager, { greeting: true })).not.toContain('save_company_website')
    })

    it("says what the person's role lacks, by group, and nothing to someone who holds everything", () => {
        const member = foremanEngineInstructions(stateWith({ isMember: true, permissions: [...DEFAULT_ROLE_PERMISSIONS.member] }))
        expect(member).toContain('The board above holds only the Boxes open to the person you are talking to.')
        expect(member).toContain('Their role gives them nothing of AI providers and models and members, and only part of')
        expect(member).not.toContain('member, not an admin')

        const viewer = foremanEngineInstructions(stateWith({ permissions: [...DEFAULT_ROLE_PERMISSIONS.viewer] }))
        expect(viewer).not.toContain('The board above holds only')
        expect(viewer).toMatch(/nothing of coworkers, answering what coworkers ask, /)

        const admin = foremanEngineInstructions(stateWith({}))
        expect(admin).not.toContain('Their role gives them')
        expect(admin).not.toContain('The board above holds only')
    })
})

describe('foremanEngineInstructions and the getting-started checklist', () => {
    it('leads an admin to the next step of a checklist still under way', () => {
        const text = foremanEngineInstructions(stateWith({ gettingStarted: { ai_provider: false, work_tool: false, invite: false, phone: null, mobile_app: null }, firstCoworker: true }))
        expect(text).toContain('The next step: plug in their own AI subscription')
    })

    it('leads past the AI subscription once they said "Not now" to the plan card', () => {
        const text = foremanEngineInstructions(stateWith({ foreman: { subscriptionOffer: { declined: ['first_coworker'] } }, gettingStarted: { ai_provider: false, work_tool: false, invite: false, phone: null, mobile_app: null }, firstCoworker: true }), { planCard: true })
        expect(text).toContain('The next step: connect a work tool to one of their coworkers')
        expect(text).not.toContain('offer_subscription')
    })

    it('hands over the one relaunch of the plan card when the hub says it is due, only where the card is drawn', () => {
        expect(foremanEngineInstructions(stateWith({ subscriptionRelaunch: true }), { planCard: true })).toContain('call offer_subscription with moment low_credit')
        expect(foremanEngineInstructions(stateWith({}), { planCard: true })).not.toContain('moment low_credit')
        expect(foremanEngineInstructions(stateWith({ subscriptionRelaunch: true }))).not.toContain('offer_subscription')
    })

    it('names the brand of an organization in the checklist and the relaunch, never Rerun', () => {
        const brand = { ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys' }
        const text = foremanEngineInstructions(stateWith({ brand, subscriptionRelaunch: true, gettingStarted: { ai_provider: false, work_tool: false, invite: false, phone: null, mobile_app: null } }), { planCard: true })
        expect(text).toContain('their Nordlys credit')
        expect(text).not.toContain('Rerun credit')
    })

    it('says nothing of a checklist it was not handed', () => {
        expect(foremanEngineInstructions(stateWith({}))).not.toContain('getting started')
    })
})

describe("foremanEngineInstructions with an organization's install instructions (RER-1580)", () => {
    const INSTRUCTIONS = 'Ask whether they start a company or grow the one they have.'
    const owed = stateWith({ foreman: { setup: { prompt: INSTRUCTIONS, templateId: 'template-1', completedAt: null } }, answers: { company_url: 'https://acme.com' } })

    it('opens the first conversation on them, in place of the usual greeting', () => {
        const instructions = foremanEngineInstructions(owed, { greeting: true, vault: true })
        expect(instructions).toContain('[[foreman:start]]')
        expect(instructions).toContain(`<install_instructions>\n${INSTRUCTIONS}\n</install_instructions>`)
        expect(instructions).toContain('they never decide the language you write in')
        expect(instructions).not.toContain('starter templates of their line of work')
    })

    it('brings them back on every turn until install_complete', () => {
        const instructions = foremanEngineInstructions(owed, { typed: true, vault: true })
        expect(instructions).toContain(INSTRUCTIONS)
        expect(instructions).toContain('call install_complete')
        expect(instructions).not.toContain('[[foreman:start]]')
    })

    it('opens the first conversation only on a box too old for install_complete', () => {
        const greeting = foremanEngineInstructions(owed, { greeting: true })
        expect(greeting).toContain(INSTRUCTIONS)
        expect(greeting).not.toContain('install_complete')
        expect(foremanEngineInstructions(owed, { typed: true })).not.toContain(INSTRUCTIONS)
    })

    it('lets go of them once they are done', () => {
        const done = stateWith({ foreman: { setup: { prompt: INSTRUCTIONS, templateId: 'template-1', completedAt: '2026-12-29T10:00:00.000Z' } } })
        expect(foremanEngineInstructions(done, { greeting: true, vault: true })).not.toContain(INSTRUCTIONS)
        expect(foremanEngineInstructions(done, { vault: true })).not.toContain('install_complete')
    })
})
