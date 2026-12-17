'use client'

import NumberFlow from '@number-flow/react'
import { AMOUNT_LOCALE, TRIAL_DAYS, trialEndDate, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, WHITE_LABEL_TIERS, WHITE_LABEL_TRIAL_WORKSPACES, whiteLabelMonthlyCents, whiteLabelWorkspaceCents } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { ExpertAvatar, initialsFromName } from '@rerun/ui/experts'
import { Logo } from '@rerun/ui/logo'
import { Badge, Spinner, useScrollFade } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { OnboardingPanel } from '@/components/onboarding/panels/OnboardingPanel'
import { CountFlow, UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { isOrganizationName, ORGANIZATION_NAME_MAX } from '@/ee/lib/organizations/names'
import { suggestSlug } from '@/ee/lib/organizations/slugs'
import type { SlugAvailability } from '@/ee/services/organization-signup.service'
import { useErrorText } from '@/hooks/useErrorText'
import { ArrowLeftIcon, CheckIcon, XIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { cn } from '@/lib/utils'
import { WHITE_LABEL_TESTIMONIAL, testimonialCopy } from '@rerun/cloud/testimonials'

import { isEmail } from '../input'
import type { ConsoleResult } from '../types'
import { ChargeLine, PaymentSection, StepRecap, type StripeCharge } from './StartPayment'
import { WorkspacesPicker } from './WorkspacesPicker'

const FORM_ID = 'white-label-start'
const SLUG_CHECK_DELAY_MS = 350

// `trial`: the free trial, unless the agency's card already had one.
export type StartValues = { name: string; slug: string; workspaces: number; trial: boolean }

export type SlugCheck = 'idle' | 'checking' | SlugAvailability

type StartViewProps = {
    initial: StartValues
    // `<slug>.<rootDomain>`, or the slug alone where organizations have no address of their own.
    rootDomain: string | null
    email: string | null
    closeHref: string
    // The card fields Stripe draws in the page. Mounted once: Stripe refuses a second Payment Element.
    payment: ReactNode
    // Null until Stripe's session has loaded: the payment cannot be confirmed before.
    charge: StripeCharge | null
    onCheckSlug: (slug: string) => Promise<SlugAvailability | null>
    // From the details to the payment: the payment is prepared with what was chosen.
    onContinue: (values: StartValues) => Promise<ConsoleResult>
    onAcceptTerms: () => Promise<ConsoleResult>
    // `email`: typed on the page by an account that has no address of its own (one born from a phone).
    onStart: (values: StartValues, payer: { email: string | null }) => Promise<ConsoleResult>
}

const clampWorkspaces = (count: number) => Math.min(WHITE_LABEL_SELF_SERVE_MAX, Math.max(WHITE_LABEL_MIN_WORKSPACES, Math.round(count) || WHITE_LABEL_MIN_WORKSPACES))

// The agency's own sign-up: a name, an address, how many client workspaces, the card and the terms.
// The price follows the count as it is typed, and the slug is checked as it is typed too.
export function StartView({ initial, rootDomain, email, closeHref, payment, charge, onCheckSlug, onContinue, onAcceptTerms, onStart }: StartViewProps) {
    const t = useTranslations('organization.start')
    const errorText = useErrorText()
    const [name, setName] = useState(initial.name)
    const [slug, setSlug] = useState(initial.slug || suggestSlug(initial.name))
    const [slugEdited, setSlugEdited] = useState(!!initial.slug)
    const [workspaces, setWorkspaces] = useState(clampWorkspaces(initial.workspaces))
    const [accepted, setAccepted] = useState(false)
    const [payerEmail, setPayerEmail] = useState('')
    const [recordingTerms, setRecordingTerms] = useState(false)
    const [step, setStep] = useState<'details' | 'payment'>('details')
    const [error, setError] = useState<string | null>(null)
    const [starting, setStarting] = useState(false)
    const startingNow = useRef(false)
    const slugCheck = useSlugCheck(slug, onCheckSlug)

    const shownSlug = slug || suggestSlug(t('namePlaceholder'))
    const brand = { name: name.trim(), address: rootDomain ? `${shownSlug}.${rootDomain}` : shownSlug }
    const nameValid = isOrganizationName(name)
    const detailsStep = step === 'details'
    const emailValid = !!email || isEmail(payerEmail.trim())
    const paymentReady = !!charge && emailValid && accepted && !recordingTerms
    const ready = nameValid && slugCheck === 'available' && (detailsStep || paymentReady)
    // Nothing is said while Stripe's fields load: their skeleton already shows it.
    const missing = !nameValid ? 'name' : slugCheck !== 'available' ? 'slug' : detailsStep ? null : !emailValid ? 'email' : !accepted ? 'terms' : null
    const reason = missing ? t(`missing.${missing}`) : undefined
    const cta = detailsStep ? t('next') : t(initial.trial ? 'submitTrial' : 'subscribe')

    const changeName = (value: string) => {
        setName(value)
        if (!slugEdited) setSlug(suggestSlug(value))
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!ready || startingNow.current) return
        startingNow.current = true
        setStarting(true)
        setError(null)
        const values = { name: name.trim(), slug, workspaces, trial: initial.trial }
        const result = detailsStep ? await onContinue(values) : await onStart(values, { email: email ? null : payerEmail.trim() })
        // A payment that went through leaves the page: the button stays busy until it is gone.
        if (result.ok && !detailsStep) return
        startingNow.current = false
        setStarting(false)
        if (result.ok) setStep('payment')
        else setError(errorText(result))
    }

    // Back to the details: what changes there may need a payment of its own, ticked again.
    const backToDetails = () => {
        setStep('details')
        setAccepted(false)
        setError(null)
    }

    // Recorded when the box is ticked, never on the button: Safari only opens Apple Pay inside the tap
    // itself, so nothing may be awaited between that tap and the payment.
    const acceptTerms = async (checked: boolean) => {
        setAccepted(checked)
        if (!checked) return
        setRecordingTerms(true)
        setError(null)
        const result = await onAcceptTerms()
        setRecordingTerms(false)
        if (result.ok) return
        setAccepted(false)
        setError(errorText(result))
    }

    const terms = <TermsField accepted={accepted} onChange={checked => void acceptTerms(checked)} />
    const submitButton = () => (
        <TooltipDisabledReason reason={reason} className="w-full">
            <Button type="submit" form={FORM_ID} size="lg" className="w-full" loading={starting} disabled={!ready}>
                {cta}
            </Button>
        </TooltipDisabledReason>
    )
    const errorLine = error && <p className="text-sm text-destructive">{error}</p>

    return (
        <div className="flex h-dvh flex-col bg-card text-foreground">
            <header className="shrink-0 border-b border-border pt-[env(safe-area-inset-top)]">
                <div className="flex h-14 items-center gap-3 px-3 sm:px-5">
                    {!detailsStep ? (
                        <Button type="button" variant="ghost" size="icon" aria-label={t('back')} onClick={backToDetails}>
                            <ArrowLeftIcon />
                        </Button>
                    ) : (
                        <Button variant="ghost" size="icon" asChild>
                            <Link href={closeHref} aria-label={t('close')}>
                                <XIcon />
                            </Link>
                        </Button>
                    )}
                    <Logo aria-hidden className="size-6 shrink-0" />
                    <p className="min-w-0 flex-1 truncate text-sm font-medium">{t('title')}</p>
                    <TooltipDisabledReason reason={reason} className="max-sm:hidden">
                        <Button type="submit" form={FORM_ID} loading={starting} disabled={!ready}>
                            {cta}
                        </Button>
                    </TooltipDisabledReason>
                </div>
            </header>
            <main className="flex min-h-0 flex-1">
                <FadeScroller className="min-w-0 flex-1">
                    <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8 sm:py-14">
                        <form id={FORM_ID} onSubmit={submit} className="space-y-6">
                            {!detailsStep ? (
                                <>
                                    <h1 className="text-3xl font-medium tracking-tight text-balance">{t('payment')}</h1>
                                    <StepRecap name={brand.name} address={brand.address} workspaces={workspaces} onEdit={backToDetails} />
                                </>
                            ) : (
                                <>
                                    <div className="space-y-2">
                                        <h1 className="text-3xl font-medium tracking-tight text-balance">{t('question')}</h1>
                                        <p className="text-sm text-muted-foreground text-pretty">{t('lead')}</p>
                                    </div>
                                    <Field label={t('name')} htmlFor="white-label-name" error={name && !nameValid ? t('nameInvalid', { max: ORGANIZATION_NAME_MAX }) : undefined}>
                                        <Input id="white-label-name" autoFocus required maxLength={ORGANIZATION_NAME_MAX + 10} placeholder={t('namePlaceholder')} value={name} onChange={event => changeName(event.target.value)} />
                                    </Field>
                                    <SlugField
                                        slug={slug}
                                        check={slugCheck}
                                        rootDomain={rootDomain}
                                        onChange={value => {
                                            setSlugEdited(true)
                                            setSlug(value.toLowerCase())
                                        }}
                                    />
                                    <WorkspacesField workspaces={workspaces} onChange={setWorkspaces} />
                                    <div className="lg:hidden">
                                        <Summary workspaces={workspaces} brand={brand} trial={initial.trial} />
                                    </div>
                                </>
                            )}
                            <div className={cn(detailsStep && 'hidden')}>
                                <PaymentSection payment={payment} />
                            </div>
                            {!detailsStep && !email && (
                                <Field label={t('email')} htmlFor="white-label-email">
                                    <Input id="white-label-email" type="email" required autoComplete="email" value={payerEmail} onChange={event => setPayerEmail(event.target.value)} />
                                </Field>
                            )}
                            <div className="space-y-4">
                                {!detailsStep && terms}
                                {errorLine}
                                <div className="sm:hidden">{submitButton()}</div>
                                {!detailsStep && <ChargeLine workspaces={workspaces} trial={initial.trial} charge={charge} />}
                            </div>
                        </form>
                        <div className="pt-10 lg:hidden">
                            <AgencyQuote />
                        </div>
                        {email && (
                            <div className="mt-auto pt-10">
                                <div className="flex items-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
                                    <ExpertAvatar initials={initialsFromName(email)} rounded="rounded-full" className="size-5 shrink-0 text-[9px]" />
                                    <span className="min-w-0 truncate">{t('signedInAs', { email })}</span>
                                </div>
                            </div>
                        )}
                    </div>
                </FadeScroller>
                <OnboardingPanel>
                    <FadeScroller className="relative h-full">
                        <div className="my-auto flex w-full flex-col items-center gap-8 px-8 py-10">
                            <Summary workspaces={workspaces} brand={brand} trial={initial.trial} />
                            <AgencyQuote />
                        </div>
                    </FadeScroller>
                </OnboardingPanel>
            </main>
        </div>
    )
}

// A column that scrolls on its own, faded at the edge that hides more. Its child can grow to the whole
// height (`flex-1`) or center itself in it (`my-auto`).
function FadeScroller({ className, children }: { className?: string; children: ReactNode }) {
    const [element, setElement] = useState<HTMLDivElement | null>(null)
    const mask = useScrollFade(element)
    return (
        <div ref={setElement} style={{ maskImage: mask, WebkitMaskImage: mask }} className={cn('flex min-h-0 flex-col overflow-y-auto', className)}>
            {children}
        </div>
    )
}

function useSlugCheck(slug: string, check: (slug: string) => Promise<SlugAvailability | null>): SlugCheck {
    const [state, setState] = useState<{ slug: string; result: SlugCheck }>({ slug: '', result: 'idle' })
    const latest = useRef(check)
    useEffect(() => {
        latest.current = check
    })
    useEffect(() => {
        if (!slug) return
        let left = false
        const timer = setTimeout(async () => {
            const answer = await latest.current(slug).catch(() => null)
            if (!left) setState({ slug, result: answer ?? 'idle' })
        }, SLUG_CHECK_DELAY_MS)
        return () => {
            left = true
            clearTimeout(timer)
        }
    }, [slug])
    if (!slug) return 'idle'
    return state.slug === slug ? state.result : 'checking'
}

function SlugField({ slug, check, rootDomain, onChange }: { slug: string; check: SlugCheck; rootDomain: string | null; onChange: (slug: string) => void }) {
    const t = useTranslations('organization.start')
    const problem = check === 'taken' || check === 'reserved' || check === 'invalid' ? t(`slugStates.${check}`) : undefined
    return (
        <Field label={t('slug')} htmlFor="white-label-slug" error={problem} helperText={problem ? undefined : t('slugHelper')}>
            <div className={cn('flex h-10 items-center overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring/40', problem && 'border-destructive')}>
                <input
                    id="white-label-slug"
                    required
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                    maxLength={40}
                    value={slug}
                    aria-invalid={!!problem}
                    onChange={event => onChange(event.target.value)}
                    className="h-full min-w-0 flex-1 bg-transparent ps-3 text-sm outline-none"
                />
                {rootDomain && <span className="shrink-0 pe-3 text-sm text-muted-foreground">.{rootDomain}</span>}
                <span className="me-3 flex size-4 shrink-0 items-center justify-center empty:hidden">
                    {check === 'checking' && <Spinner />}
                    {check === 'available' && <CheckIcon aria-label={t('slugStates.available')} className="size-4 text-success" />}
                    {problem && <XIcon aria-hidden className="size-4 text-destructive" />}
                </span>
            </div>
        </Field>
    )
}

function WorkspacesField({ workspaces, onChange }: { workspaces: number; onChange: (count: number) => void }) {
    const t = useTranslations('organization.start')
    return (
        <Field label={t('workspaces')} htmlFor="white-label-workspaces">
            <WorkspacesPicker id="white-label-workspaces" workspaces={workspaces} onChange={onChange} />
        </Field>
    )
}

function TermsField({ accepted, onChange }: { accepted: boolean; onChange: (accepted: boolean) => void }) {
    const t = useTranslations('organization.start')
    return (
        <label className="flex cursor-pointer items-start gap-3 text-sm text-muted-foreground">
            <Checkbox size="sm" checked={accepted} onCheckedChange={value => onChange(value === true)} className="mt-0.5 shrink-0" />
            <span>{t.rich('terms', { terms: chunks => <TermsLink href={landingUrl('/terms')}>{chunks}</TermsLink>, partner: chunks => <TermsLink href={landingUrl('/white-label-terms')}>{chunks}</TermsLink> })}</span>
        </label>
    )
}

function TermsLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">
            {children}
        </a>
    )
}

const INCLUDED = ['brand', 'clients', 'team', 'credit'] as const

const BASE_CENTS = WHITE_LABEL_TIERS[0]!.cents

type BrandPreview = { name: string; address: string }

// What the count costs, every workspace at the price the total reaches, under the agency's own brand
// as it is typed. With the trial, nothing today and the total from the day it ends.
function Summary({ workspaces, brand, trial }: { workspaces: number; brand: BrandPreview; trial: boolean }) {
    const t = useTranslations('organization.start')
    const locale = useLocale()
    const workspaceCents = whiteLabelWorkspaceCents(workspaces)
    const totalCents = whiteLabelMonthlyCents(workspaces)
    const savedCents = Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES) * (BASE_CENTS - workspaceCents)
    const saving = 1 - workspaceCents / BASE_CENTS
    const shownName = brand.name || t('namePlaceholder')
    return (
        <section aria-label={t('summary.title')} className="w-full max-w-md overflow-hidden rounded-2xl bg-card ring-1 ring-border lg:shadow-2xl">
            <div className="flex items-center gap-3 border-b border-border p-5 sm:px-6">
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-base font-semibold text-brand-ink">
                    {shownName.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                    <p className={cn('truncate font-medium', !brand.name && 'text-muted-foreground')}>{shownName}</p>
                    <p className="truncate text-xs text-muted-foreground">{brand.address}</p>
                </div>
            </div>
            <div className="space-y-5 p-5 sm:p-6">
                <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t('summary.perWorkspace')}</p>
                        {saving > 0 && (
                            <Badge size="sm" tone="green">
                                {t.rich('summary.save', { percent: () => <NumberFlow value={saving} format={{ style: 'percent', maximumFractionDigits: 0 }} locales={AMOUNT_LOCALE} /> })}
                            </Badge>
                        )}
                    </div>
                    <p className="flex items-baseline gap-1.5">
                        <span className="text-5xl font-medium tracking-tight tabular-nums">
                            <UsdFlow cents={workspaceCents} />
                        </span>
                        <span className="text-sm text-muted-foreground">{t('summary.perMonth')}</span>
                    </p>
                    {savedCents > 0 && <p className="text-sm text-brand-text">{t.rich('summary.saved', { amount: () => <UsdFlow cents={savedCents} /> })}</p>}
                </div>
                <dl className="space-y-2 border-t border-border pt-4 text-sm">
                    <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">{t.rich('summary.line', { count: workspaces, n: () => <CountFlow value={workspaces} />, price: () => <UsdFlow cents={workspaceCents} /> })}</dt>
                        <dd className="font-medium tabular-nums">
                            <UsdFlow cents={totalCents} />
                        </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <dt className="font-medium">{t('summary.total')}</dt>
                        <dd className="text-xl font-medium tabular-nums">
                            <UsdFlow cents={totalCents} />
                        </dd>
                    </div>
                    {trial && (
                        <div className="flex items-center justify-between gap-3">
                            <dt className="font-medium">{t('summary.dueToday')}</dt>
                            <dd className="text-xl font-medium tabular-nums">
                                <UsdFlow cents={0} />
                            </dd>
                        </div>
                    )}
                </dl>
                <ul className="space-y-2.5 border-t border-border pt-4">
                    {INCLUDED.map(id => (
                        <li key={id} className="flex items-start gap-3 text-sm">
                            <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
                            <span>{t(`summary.included.${id}`)}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-xs text-muted-foreground text-pretty">
                    {trial ? t('summary.trialTerms', { days: TRIAL_DAYS, count: WHITE_LABEL_TRIAL_WORKSPACES, date: longDate(trialEndDate(), locale) }) : t('summary.terms')}
                </p>
            </div>
        </section>
    )
}

// An agency that already resells, quoted under the price. A build without quotes shows nothing.
function AgencyQuote() {
    const t = useTranslations('billing.parts')
    const locale = useLocale()
    if (!WHITE_LABEL_TESTIMONIAL) return null
    const testimonial = WHITE_LABEL_TESTIMONIAL
    const copy = testimonialCopy(testimonial, locale)
    return (
        <figure className="flex w-full max-w-md flex-col gap-4">
            <blockquote dir="auto" className="text-lg leading-snug font-medium tracking-tight text-pretty">
                {t('quoted', { quote: copy.quote })}
            </blockquote>
            <figcaption className="flex items-center gap-3">
                <ExpertAvatar initials={initialsFromName(testimonial.author)} src={testimonial.avatar} alt={testimonial.author} rounded="rounded-full" className="size-9 shrink-0 text-[11px]" />
                <span className="min-w-0">
                    <span className="block text-sm font-medium">{testimonial.author}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {copy.role} · {testimonial.company}
                    </span>
                </span>
                {testimonial.companyLogo && (
                    <img src={testimonial.companyLogo} alt="" className="ms-auto size-6 object-contain" />
                )}
            </figcaption>
        </figure>
    )
}
