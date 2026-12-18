import { looksLikeEmail, looksLikeSite, sectorById, type ForemanIntakeRequest, type SectorId, type TemplateCategory } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { ApiError } from '@/api/client'
import { useSystemBack } from '@/lib/system-back'

export type QuestionStep = 'name' | 'sector' | 'notifications' | 'team' | 'apps'

// `query`: what is typed in the search (a line of work, or a site); `own`: the typed words kept as the answer.
export type SectorAnswer = { sector: SectorId | null; query: string; own: string | null }

// What is kept on the phone for an app killed on a question.
export type QuestionsProgress = { step: QuestionStep; sector: SectorId | null; invites: string[]; apps: string[] }

export type InviteRefusal = { email: string; reason: 'alreadyIn' | 'noSeat' | 'failed' }

type QuestionsOptions = {
    knownFirstName: string | null
    // Whether iOS or Android may still ask for notifications: a decided permission skips the question.
    askNotifications: boolean
    // Where an app killed on a question left it, once the line of work is saved.
    resume: QuestionsProgress | null
    decideIndustry: (input: string) => Promise<TemplateCategory | null>
    saveIntake: (intake: ForemanIntakeRequest) => Promise<void>
    allowNotifications: () => Promise<void>
    invite: (email: string) => Promise<void>
    saveApps: (apps: string[]) => Promise<void>
    onProgress: (progress: QuestionsProgress) => void
    onStep: (step: QuestionStep, done: boolean, skipped?: boolean) => void
    onDone: () => void
}

// The phone's questions (Yazio's frame around the app's own pages): the first name only when nobody
// gave it, the line of work, notifications only while the phone may still ask, the team, the apps they
// use. The line of work is saved as it is answered; the apps at the end. The web's questions stay its own.
export function useQuestions(options: QuestionsOptions) {
    const { knownFirstName, askNotifications, resume } = options
    const steps: QuestionStep[] = [...(knownFirstName?.trim() ? [] : (['name'] as const)), 'sector', ...(askNotifications ? (['notifications'] as const) : []), 'team', 'apps']
    const [index, setIndex] = useState(() => Math.max(0, resume ? steps.indexOf(resume.step) : 0))
    const step = steps[Math.min(index, steps.length - 1)]
    const [firstName, setFirstName] = useState('')
    const [sector, setSector] = useState<SectorAnswer>({ sector: resume?.sector ?? null, query: '', own: null })
    const [more, setMore] = useState(false)
    const [typedEmail, setTypedEmail] = useState('')
    const [invites, setInvites] = useState<string[]>(resume?.invites ?? [])
    const [inviting, setInviting] = useState(false)
    const [refusal, setRefusal] = useState<InviteRefusal | null>(null)
    const [apps, setApps] = useState<string[]>(resume?.apps ?? [])
    const [saving, setSaving] = useState(false)
    const [saveFailed, setSaveFailed] = useState(false)

    useEffect(() => {
        options.onStep(step, false)
        // Each question is reported once, as it shows.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step])

    const moveTo = (next: number, done = true, skipped = false) => {
        options.onStep(step, done, skipped)
        if (next >= steps.length) return options.onDone()
        setSaveFailed(false)
        setIndex(next)
        options.onProgress({ step: steps[next], sector: sector.sector, invites, apps })
    }

    const advance = (skipped = false) => moveTo(index + 1, true, skipped)

    const sectorAnswered = !!sector.sector || !!sector.own?.trim()

    const intakeOf = async (): Promise<ForemanIntakeRequest> => {
        const picked = sectorById(sector.sector)
        const own = sector.own?.trim() || null
        const site = own && looksLikeSite(own) ? own : null
        const decided = own ? await options.decideIndustry(own).catch(() => null) : null
        return { companyUrl: site, industry: picked?.category ?? null, decidedIndustry: decided, industryLabel: own && !site ? own : null, position: null, firstName: firstName.trim() || knownFirstName?.trim() || null, sector: picked?.id ?? null }
    }

    // A save that fails keeps the person on the question, with what they answered.
    const runSave = async (run: () => Promise<void>, then: () => void) => {
        setSaving(true)
        setSaveFailed(false)
        try {
            await run()
            then()
        } catch {
            setSaveFailed(true)
        } finally {
            setSaving(false)
        }
    }

    const next = () => {
        if (saving) return
        if (step === 'name') return firstName.trim() ? advance() : undefined
        if (step === 'sector') return sectorAnswered ? void runSave(async () => options.saveIntake(await intakeOf()), () => advance()) : undefined
        if (step === 'notifications') return void runSave(options.allowNotifications, () => advance())
        if (step === 'team') return advance(invites.length === 0)
        if (step === 'apps') return apps.length ? void runSave(() => options.saveApps(apps), () => advance()) : advance(true)
    }

    const later = () => advance(true)

    const invite = async () => {
        const email = typedEmail.trim().toLowerCase()
        if (!looksLikeEmail(email) || inviting) return
        if (invites.includes(email)) return setTypedEmail('')
        setInviting(true)
        setRefusal(null)
        try {
            await options.invite(email)
            const next = [...invites, email]
            setInvites(next)
            setTypedEmail('')
            options.onProgress({ step, sector: sector.sector, invites: next, apps })
        } catch (err) {
            const code = err instanceof ApiError ? err.code : undefined
            setRefusal({ email, reason: code === 'alreadyMember' ? 'alreadyIn' : code === 'seatLimit' ? 'noSeat' : 'failed' })
        } finally {
            setInviting(false)
        }
    }

    const toggleApp = (slug: string) => {
        const next = apps.includes(slug) ? apps.filter(other => other !== slug) : [...apps, slug]
        setApps(next)
        options.onProgress({ step, sector: sector.sector, invites, apps: next })
    }

    const back = () => {
        if (index === 0 || saving) return
        setSaveFailed(false)
        setIndex(index - 1)
    }

    // The onboarding is the app's first screen: Android's back walks its questions back, as the button does.
    useSystemBack(index > 0 && !saving, back)

    return {
        steps,
        step,
        index,
        firstName,
        setFirstName,
        sector,
        setSector,
        sectorAnswered,
        more,
        showMore: () => setMore(true),
        typedEmail,
        setTypedEmail: (text: string) => {
            setRefusal(null)
            setTypedEmail(text)
        },
        invites,
        inviting,
        refusal,
        invite,
        apps,
        toggleApp,
        saving,
        saveFailed,
        next,
        later,
        back,
    }
}

export type QuestionsController = ReturnType<typeof useQuestions>
