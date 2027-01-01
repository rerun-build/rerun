'use client'

import { track } from '@rerun/analytics/client'
import { InfoHint, UnsavedChangesBar } from '@rerun/ui/forms'
import { PANEL_CARD, PanelToggle } from '@rerun/ui/primitives'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { CONSOLE_BRAND_THEME, type PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { helpCenterUrl } from '@/lib/brand/links'
import { LockIcon, MoonIcon, SunIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { CoworkerImages } from '../CoworkerImages'
import { useHeldBy, type WriteGuard } from '../frame/WriteGuard'
import { BRAND_NAME_REFUSED } from '../input'
import { ConsolePage, TaskCard } from '../page/ConsolePage'
import { Section } from '../parts'
import { PREVIEW_COWORKER_IMAGES } from '../preview-message'
import { SignInPanelField } from '../SignInPanelField'
import type { BrandFields, WriteBlock } from '../types'
import { useUnsavedGuard } from '../useUnsavedGuard'
import { WordmarkField } from '../WordmarkField'
import { ColorField, LogoField } from './BrandFields'
import { BrandScene } from './BrandScene'
import { useBrandDraft, type BrandDraftState, type SaveBrand, type SavedBrand } from './useBrandDraft'

type BrandViewProps = SavedBrand & {
    block: WriteBlock | null
    passwordSignIn?: { on: boolean; onChange: (on: boolean) => void }
    onSave: SaveBrand
}

const FORM_ID = 'organization-brand'
const BLOCKS = 'grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 lg:grid-cols-2'

const infoOpened = (section: string) => () => track('brand_info_opened', { section })

export function BrandView({ block, passwordSignIn, onSave, ...saved }: BrandViewProps) {
    const t = useTranslations('organization.brand')
    const held = useHeldBy(block)
    const draft = useBrandDraft(saved, onSave)
    const { fields, set, logo, pictures, shown, problems, changed, dirty } = draft
    const [theme, setTheme] = useState<PreviewTheme>('light')
    const guard = useUnsavedGuard(dirty)
    const exiting = (action: 'discard' | 'leave_confirmed' | 'stay') => track('brand_unsaved_exit', { action, fields_changed: changed })
    // Leave closes its dialog too, which is no choice to stay.
    const left = useRef(false)
    const colorProblem = problems.color && t(problems.color)

    return (
        <>
            <ConsolePage
                title={t('title')}
                lead={t('lead')}
                footer={<UnsavedChangesBar dirty={dirty} saving={draft.saving} error={draft.error} form={FORM_ID} saveDisabled={Object.keys(problems).length > 0} onDiscard={() => (exiting('discard'), draft.discard())} />}
            >
                <div className="flex flex-col gap-10">
                    {/* Beside its fields, tied by id: the preview shows the real sign-in page, a form of its own. */}
                    <form
                        id={FORM_ID}
                        noValidate
                        onSubmit={(event: FormEvent) => {
                            event.preventDefault()
                            held.allow(() => void draft.save())()
                        }}
                        className="hidden"
                    />
                    <TaskCard
                        title={t('essentials.title')}
                        info={
                            <InfoHint about={t('essentials.title')} onOpen={infoOpened('essentials')}>
                                {t('essentials.info')}
                            </InfoHint>
                        }
                        line={!saved.iconUrl && !block && t('essentials.line')}
                        side={<Scene draft={draft} theme={theme} onTheme={setTheme} />}
                    >
                        <LogoField name={shown.name} logo={logo} held={held} />
                        <ColorField form={FORM_ID} value={fields.color} error={colorProblem} logo={logo} theme={theme} held={held} onChange={color => set('color', color)} />
                    </TaskCard>
                    <div className={BLOCKS}>
                        <Block name="identity" title={t('identity.title')} info={t('identity.info')}>
                            <TextField name="name" label={t('name')} draft={draft} held={held} />
                            <WordmarkField full={pictures.full} wordmark={pictures.wordmark} held={held} error={pictures.problems.wordmark ?? undefined} onStyle={pictures.pickWordmarkStyle} onPick={pictures.pickWordmark} onClear={pictures.clearWordmark} />
                        </Block>
                        <Block name="sign_in" title={t('signIn.title')} info={t('signIn.info')}>
                            <Field error={pictures.problems.signIn ?? undefined}>
                                <SignInPanelField panel={shown.signInPanel} imageUrl={pictures.signInImageUrl} color={draft.color} held={held} onChange={pictures.pickSignInPanel} onPickImage={pictures.pickSignInImage} />
                            </Field>
                            {passwordSignIn && (
                                <div className="-mx-4 -mb-4 border-t border-border/70 sm:-mx-5 sm:-mb-5">
                                    <PanelToggle icon={LockIcon} title={t('signIn.password.title')} description={t('signIn.password.description')} checked={passwordSignIn.on} onCheckedChange={held.allow(passwordSignIn.onChange)} />
                                </div>
                            )}
                        </Block>
                        <Block name="contact" title={t('contact.title')} info={t('contact.info')}>
                            <TextField name="supportEmail" id="brand-support" type="email" label={t('support')} hint={t('supportHint')} placeholder={t('supportPlaceholder')} draft={draft} held={held} />
                            <TextField name="docsUrl" optional label={t('docs')} placeholder={helpCenterUrl(saved.brand) ?? undefined} draft={draft} held={held} />
                        </Block>
                        <Block name="legal" title={t('legal.title')} info={t('legal.info')}>
                            <TextField name="termsUrl" optional label={t('terms')} draft={draft} held={held} />
                            <TextField name="privacyUrl" optional label={t('privacy')} draft={draft} held={held} />
                            <TextField name="billingUrl" optional label={t('paymentPage')} hint={t('paymentPageHint')} draft={draft} held={held} />
                        </Block>
                    </div>
                </div>
                <CoworkerImages
                    images={pictures.images.map(({ id, name, url }) => ({ id, name, imageUrl: url }))}
                    chiefOfStaffImageUrl={pictures.chiefOfStaffUrl}
                    block={block}
                    problem={pictures.problems.images}
                    onAdd={pictures.addImages}
                    onRename={pictures.renameImage}
                    onRemove={pictures.removeImage}
                    onChiefOfStaffImage={pictures.pickChiefOfStaff}
                />
                <Section title={t('themeLink.title')}>
                    <div className={cn(PANEL_CARD, 'flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5')}>
                        <p className="text-sm text-pretty text-muted-foreground">{t('themeLink.description')}</p>
                        <Button asChild variant="outline" className="shrink-0 self-start rounded-full sm:self-auto">
                            <Link href={CONSOLE_BRAND_THEME} onClick={() => track('brand_theme_opened', { source: 'theme_block' })}>
                                {t('themeLink.open')}
                            </Link>
                        </Button>
                    </div>
                </Section>
            </ConsolePage>
            <ConfirmDialog
                open={guard.asking}
                onOpenChange={open => {
                    if (open) return
                    if (!left.current) exiting('stay')
                    left.current = false
                    guard.stay()
                }}
                title={t('leave.title')}
                description={t('leave.description')}
                confirmLabel={t('leave.confirm')}
                cancelLabel={t('leave.stay')}
                onConfirm={() => {
                    left.current = true
                    exiting('leave_confirmed')
                    guard.leave()
                }}
            />
        </>
    )
}

function Block({ name, title, info, children }: { name: string; title: string; info: string; children: ReactNode }) {
    return (
        <Section title={title} info={info} onInfo={infoOpened(name)}>
            <div className={cn(PANEL_CARD, 'space-y-5 p-4 sm:p-5')}>{children}</div>
        </Section>
    )
}

type TextFieldProps = { name: Exclude<keyof BrandFields, 'color'>; id?: string; label: string; hint?: string; placeholder?: string; optional?: boolean; type?: string; draft: BrandDraftState; held: WriteGuard }

function TextField({ name, id = `brand-${name}`, label, hint, placeholder, optional, type, draft, held }: TextFieldProps) {
    const t = useTranslations('organization.brand')
    const link = name.endsWith('Url')
    const problem = draft.problems[name]
    const error = problem && (problem === 'nameInvalid' ? t('nameInvalid', { list: BRAND_NAME_REFUSED }) : t(problem))
    return (
        <Field label={label} optional={optional} htmlFor={id} helperText={hint} error={error}>
            <Input id={id} form={FORM_ID} name={name} type={type} inputMode={link ? 'url' : undefined} placeholder={placeholder ?? (link ? 'https://' : undefined)} value={draft.fields[name]} aria-invalid={!!problem || undefined} onChange={event => draft.set(name, event.target.value)} {...held.field} />
        </Field>
    )
}

function Scene({ draft, theme, onTheme }: { draft: BrandDraftState; theme: PreviewTheme; onTheme: (theme: PreviewTheme) => void }) {
    const t = useTranslations('organization.brand.compare')
    const counted = useRef(false)
    const pick = (next: PreviewTheme) => {
        if (!counted.current) track('brand_preview_used', { action: next })
        counted.current = true
        onTheme(next)
    }
    return (
        <>
            <BrandScene brand={draft.shown} theme={theme} coworkerImageUrls={draft.pictures.images.slice(0, PREVIEW_COWORKER_IMAGES).map(({ url }) => url)} className="min-h-0 flex-1" />
            <div className="absolute end-3 top-3 z-20">
                <Segmented
                    variant="floating"
                    options={[
                        { value: 'light', label: t('light'), icon: SunIcon },
                        { value: 'dark', label: t('dark'), icon: MoonIcon },
                    ]}
                    value={theme}
                    onChange={pick}
                />
            </div>
        </>
    )
}

export function BrandSkeleton() {
    const t = useTranslations('organization.brand')
    const blocks = [
        { title: t('identity.title'), fields: [t('name'), t('wordmark.style')] },
        { title: t('signIn.title'), fields: [t('signIn.kinds.none')] },
        { title: t('contact.title'), fields: [t('support'), t('docs')] },
        { title: t('legal.title'), fields: [t('terms'), t('privacy'), t('paymentPage')] },
    ]
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <TaskCard title={t('essentials.title')} side={<Skeleton className="size-full flex-1 rounded-xl" />}>
                <div className="flex items-center gap-4">
                    <Skeleton className="size-16 rounded-2xl" />
                    <Skeleton className="h-4 w-32" />
                </div>
                <div className="flex gap-2.5">
                    {Array.from({ length: 6 }, (_, index) => (
                        <Skeleton key={index} className="size-8 rounded-full" />
                    ))}
                </div>
            </TaskCard>
            <div className={BLOCKS}>
                {blocks.map(({ title, fields }) => (
                    <Section key={title} title={title}>
                        <div className={cn(PANEL_CARD, 'space-y-5 p-4 sm:p-5')}>
                            {fields.map(label => (
                                <div key={label} className="space-y-2">
                                    <p className="text-sm font-medium">{label}</p>
                                    <Skeleton className="h-9 w-full rounded-lg" />
                                </div>
                            ))}
                        </div>
                    </Section>
                ))}
            </div>
        </ConsolePage>
    )
}
