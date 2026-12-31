'use client'

import NumberFlow from '@number-flow/react'
import { AMOUNT_LOCALE, creditPriceCents, ORGANIZATION_CREDIT_MIN_USD, TRIAL_DAYS, trialEndDate, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_TRIAL_WORKSPACES, whiteLabelMonthlyCents, whiteLabelWorkspaceCents, type Currency } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { ExpertAvatar, initialsFromName } from '@rerun/ui/experts'
import { CurrencyPicker, CurrencyProvider, useCurrency } from '@rerun/ui/forms'
import { Logo } from '@rerun/ui/logo'
import { Badge, GlassStatus, useScrollFade } from '@rerun/ui/primitives'
import { StepTransition, useStepDirection } from '@rerun/ui/steps'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { OnboardingPanel } from '@/components/onboarding/panels/OnboardingPanel'
import { CountFlow, PriceLine, UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { clampWorkspaces } from '@/ee/lib/organizations/agency-offer'
import type { PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { isOrganizationName, ORGANIZATION_NAME_MAX } from '@/ee/lib/organizations/names'
import { suggestSlug } from '@/ee/lib/organizations/slugs'
import { useErrorText } from '@/hooks/useErrorText'
import { usePriceText } from '@/hooks/usePriceText'
import { ArrowLeftIcon, CheckIcon, XIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { cn } from '@/lib/utils'
import { WHITE_LABEL_TESTIMONIAL, testimonialCopy } from '@rerun/cloud/testimonials'

import { isEmail } from '../input'
import type { ConsoleResult } from '../types'
import { BrandColorField, BrandLogoField, BrandLookScreen, BrandMark, PreviewPickers, useBrandLook, type BrandLook, type BrandSurface } from './BrandLook'
import { ChargeLine, PaymentSection, StepRecap, type StripeCharge } from './StartPayment'
import { START_STEPS, StartStepper, type StartStep } from './StartStepper'
import { WorkspacesPicker } from './WorkspacesPicker'

const FORM_ID = 'white-label-start'

// `trial`: the free trial, unless the agency's card already had one.
export type StartValues = { name: string; workspaces: number; trial: boolean }
// The look picked on the brand step, given to the organization once it is paid for.
export type StartLook = { color: string | null; icon: File | null }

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
    // From the brand step to the payment, and again when another currency is picked there: the payment is
    // prepared with what was chosen.
    onContinue: (values: StartValues, look: StartLook, currency: Currency) => Promise<ConsoleResult>
    onAcceptTerms: () => Promise<ConsoleResult>
    // `email`: typed on the page by an account that has no address of its own (one born from a phone).
    onStart: (values: StartValues, payer: { email: string | null }) => Promise<ConsoleResult>
}

// The agency's own sign-up: a name and how many client workspaces, then its logo and colour on a live
// preview of its app, then the card and the terms. The price follows the count as it is typed. The
// address shown is the one the name gives: the server makes it free with `-2`, `-3`... if another
// organization already has it.
export function StartView({ initial, rootDomain, email, closeHref, payment, charge, onContinue, onAcceptTerms, onStart }: StartViewProps) {
    const t = useTranslations('organization.start')
    const tBrand = useTranslations('organization.start.brand')
    const errorText = useErrorText()
    const { currency, setCurrency } = useCurrency()
    const [name, setName] = useState(initial.name)
    const [workspaces, setWorkspaces] = useState(clampWorkspaces(initial.workspaces))
    const [accepted, setAccepted] = useState(false)
    const [payerEmail, setPayerEmail] = useState('')
    const [recordingTerms, setRecordingTerms] = useState(false)
    const [step, setStep] = useState<StartStep>('details')
    const direction = useStepDirection(START_STEPS.indexOf(step))
    const [surface, setSurface] = useState<BrandSurface>('app')
    const [theme, setTheme] = useState<PreviewTheme>('light')
    const [error, setError] = useState<string | null>(null)
    const [starting, setStarting] = useState(false)
    const startingNow = useRef(false)

    // A name that gives no address of its own gets `org-` and random characters from the server.
    const shownSlug = name.trim() ? suggestSlug(name) || 'org-…' : suggestSlug(t('namePlaceholder'))
    const brand = { name: name.trim(), address: rootDomain ? `${shownSlug}.${rootDomain}` : shownSlug }
    const look = useBrandLook(brand.name || t('namePlaceholder'), brand.address)
    const nameValid = isOrganizationName(name)
    const beforePayment = step !== 'payment'
    const emailValid = !!email || isEmail(payerEmail.trim())
    const paymentReady = !!charge && emailValid && accepted && !recordingTerms
    const ready = nameValid && (beforePayment || paymentReady)
    // Nothing is said while Stripe's fields load: their skeleton already shows it.
    const missing = !nameValid ? 'name' : beforePayment ? null : !emailValid ? 'email' : !accepted ? 'terms' : null
    const reason = missing ? t(`missing.${missing}`) : undefined
    const cta = beforePayment ? t('next') : t(initial.trial ? 'submitTrial' : 'subscribe')

    const values = { name: name.trim(), workspaces, trial: initial.trial }
    const prepare = (paidIn: Currency) => onContinue(values, { color: look.color, icon: look.icon?.file ?? null }, paidIn)

    // A payment is sold in one currency: on that step, picking the other prepares a new one, whose terms are
    // ticked again.
    const pickCurrency = async (picked: Currency) => {
        if (startingNow.current) return
        setCurrency?.(picked)
        if (beforePayment) return
        startingNow.current = true
        setStarting(true)
        setAccepted(false)
        setError(null)
        const result = await prepare(picked)
        startingNow.current = false
        setStarting(false)
        if (!result.ok) setError(errorText(result))
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!ready || startingNow.current) return
        if (step === 'details') return setStep('brand')
        startingNow.current = true
        setStarting(true)
        setError(null)
        const result = beforePayment ? await prepare(currency) : await onStart(values, { email: email ? null : payerEmail.trim() })
        // A payment that went through leaves the page: the button stays busy until it is gone.
        if (result.ok && !beforePayment) return
        startingNow.current = false
        setStarting(false)
        if (result.ok) setStep('payment')
        else setError(errorText(result))
    }

    // Back a step: what changes there may need a payment of its own, ticked again.
    const backTo = (previous: 'details' | 'brand') => {
        setStep(previous)
        setAccepted(false)
        setError(null)
    }
    const backToDetails = () => backTo('details')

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

    const pickers = <PreviewPickers surface={surface} theme={theme} onSurface={setSurface} onTheme={setTheme} />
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
        <CurrencyProvider currency={currency} onChange={setCurrency && pickCurrency}>
        <div className="flex h-dvh flex-col bg-card text-foreground">
            <header className="shrink-0 border-b border-border pt-[env(safe-area-inset-top)]">
                <div className="flex h-14 items-center gap-3 px-3 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_1fr] sm:px-5">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                        {step !== 'details' ? (
                            <Button type="button" variant="ghost" size="icon" aria-label={t('back')} disabled={starting} onClick={() => backTo(step === 'payment' ? 'brand' : 'details')}>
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
                        <p className="min-w-0 truncate text-sm font-medium">{t('title')}</p>
                    </div>
                    <StartStepper step={step} trial={initial.trial} className="max-sm:hidden" />
                    <div className="flex justify-end">
                        <TooltipDisabledReason reason={reason} className="max-sm:hidden">
                            <Button type="submit" form={FORM_ID} loading={starting} disabled={!ready}>
                                {cta}
                            </Button>
                        </TooltipDisabledReason>
                    </div>
                </div>
            </header>
            <main className="flex min-h-0 flex-1">
                <FadeScroller className="min-w-0 flex-1">
                    <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8 sm:py-14">
                        <StartStepper step={step} trial={initial.trial} className="mb-8 sm:hidden" />
                        <StepTransition stepKey={step} direction={direction} mode="popLayout">
                            {step === 'brand' && (
                                <div className="mb-6 space-y-6">
                                    <h1 className="text-3xl font-medium tracking-tight text-balance">{tBrand('title')}</h1>
                                    {/* Out of the form: the preview's composer is a form of its own. */}
                                    <div className="space-y-3 lg:hidden">
                                        {pickers}
                                        <div className="h-64 rounded-2xl bg-muted/50 p-3 sm:h-80">
                                            <BrandLookScreen look={look} surface={surface} theme={theme} />
                                        </div>
                                    </div>
                                </div>
                            )}
                        </StepTransition>
                        <form id={FORM_ID} onSubmit={submit} className="relative space-y-6">
                            <StepTransition stepKey={step} direction={direction} mode="popLayout" className="space-y-6">
                                {!beforePayment ? (
                                    <>
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <h1 className="text-3xl font-medium tracking-tight text-balance">{t('payment')}</h1>
                                            {setCurrency && <CurrencyPicker value={currency} onChange={picked => void pickCurrency(picked)} disabled={starting} className="lg:hidden" />}
                                        </div>
                                        <StepRecap name={brand.name} address={brand.address} workspaces={workspaces} look={look} onEdit={backToDetails} />
                                    </>
                                ) : step === 'brand' ? (
                                    <>
                                        <BrandLogoField look={look} />
                                        <BrandColorField look={look} />
                                    </>
                                ) : (
                                    <>
                                        <div className="space-y-2">
                                            <h1 className="text-3xl font-medium tracking-tight text-balance">{t('question')}</h1>
                                            <p className="text-sm text-muted-foreground text-pretty">{t('lead')}</p>
                                        </div>
                                        <Field label={t('name')} htmlFor="white-label-name" error={name && !nameValid ? t('nameInvalid', { max: ORGANIZATION_NAME_MAX }) : undefined}>
                                            <Input id="white-label-name" autoFocus required maxLength={ORGANIZATION_NAME_MAX + 10} placeholder={t('namePlaceholder')} value={name} onChange={event => setName(event.target.value)} />
                                        </Field>
                                        <WorkspacesField workspaces={workspaces} onChange={setWorkspaces} />
                                        <div className="lg:hidden">
                                            <Summary workspaces={workspaces} brand={brand} look={look} trial={initial.trial} locked={starting} />
                                        </div>
                                    </>
                                )}
                            </StepTransition>
                            {/* Kept mounted on every step: Stripe refuses a second Payment Element. */}
                            <div className={cn(beforePayment ? 'hidden' : 'animate-in fade-in slide-in-from-bottom-2 duration-500')}>
                                <PaymentSection payment={payment} />
                            </div>
                            {!beforePayment && !email && (
                                <Field label={t('email')} htmlFor="white-label-email">
                                    <Input id="white-label-email" type="email" required autoComplete="email" value={payerEmail} onChange={event => setPayerEmail(event.target.value)} />
                                </Field>
                            )}
                            <div className="space-y-4">
                                {!beforePayment && terms}
                                {errorLine}
                                <div className="sm:hidden">{submitButton()}</div>
                                {!beforePayment && (
                                    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                                        {(initial.trial ? (['cancelAnytime', 'noChargeToday'] as const) : (['cancelAnytime'] as const)).map(reassurance => (
                                            <li key={reassurance} className="flex items-center gap-1.5">
                                                <GlassStatus size="xs" />
                                                {t(reassurance)}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {!beforePayment && <ChargeLine workspaces={workspaces} trial={initial.trial} charge={charge} />}
                            </div>
                        </form>
                        <div className={cn('pt-10 lg:hidden', step === 'brand' && 'hidden')}>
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
                    <StepTransition stepKey={step === 'brand' ? 'preview' : 'summary'} direction={direction} mode="popLayout" className="h-full">
                        {step === 'brand' ? (
                            <div className="relative flex h-full flex-col gap-6 p-8">
                                {pickers}
                                <BrandLookScreen look={look} surface={surface} theme={theme} className="min-h-0 flex-1" />
                            </div>
                        ) : (
                            <FadeScroller className="relative h-full">
                                <div className="my-auto flex w-full flex-col items-center gap-8 px-8 py-10">
                                    <Summary workspaces={workspaces} brand={brand} look={look} trial={initial.trial} locked={starting} />
                                    <AgencyQuote />
                                </div>
                            </FadeScroller>
                        )}
                    </StepTransition>
                </OnboardingPanel>
            </main>
        </div>
        </CurrencyProvider>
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

type BrandPreview = { name: string; address: string }

// What the count costs, every workspace at the price the total reaches, under the agency's own brand
// as it is typed. With the trial, nothing today and the total from the day it ends.
export function Summary({ workspaces, brand, look, trial, locked }: { workspaces: number; brand: BrandPreview; look?: BrandLook; trial: boolean; locked?: boolean }) {
    const { currency } = useCurrency()
    const money = usePriceText()
    const t = useTranslations('organization.start')
    const locale = useLocale()
    const workspaceCents = whiteLabelWorkspaceCents(workspaces, currency)
    const totalCents = whiteLabelMonthlyCents(workspaces, currency)
    const baseCents = whiteLabelWorkspaceCents(WHITE_LABEL_MIN_WORKSPACES, currency)
    const savedCents = Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES) * (baseCents - workspaceCents)
    const saving = 1 - workspaceCents / baseCents
    const shownName = brand.name || t('namePlaceholder')
    return (
        <section aria-label={t('summary.title')} className="w-full max-w-md overflow-hidden rounded-2xl bg-card ring-1 ring-border lg:shadow-2xl">
            <div className="flex items-center gap-3 border-b border-border p-5 sm:px-6">
                <BrandMark name={shownName} look={look} className="size-10 rounded-xl text-base" />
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
                    <PriceLine locked={locked}>{savedCents > 0 ? <span className="text-brand-text">{t.rich('summary.saved', { amount: () => <UsdFlow cents={savedCents} /> })}</span> : null}</PriceLine>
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
                            <span>{id === 'credit' ? t('summary.included.credit', { price: money(creditPriceCents(ORGANIZATION_CREDIT_MIN_USD, currency)) }) : t(`summary.included.${id}`)}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-xs text-muted-foreground text-pretty">
                    {trial ? t('summary.trialTerms', { days: TRIAL_DAYS, count: WHITE_LABEL_TRIAL_WORKSPACES, date: longDate(trialEndDate(), locale), currency }) : t('summary.terms', { currency })}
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
