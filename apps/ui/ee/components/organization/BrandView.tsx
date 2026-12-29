'use client'

import { brandPalette, COWORKER_IMAGE_LIMIT, hasWordmark, normalizeHex, type Brand, type OrganizationCoworkerImage, type SignInPanel } from '@rerun/contracts'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type FormEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useErrorText } from '@/hooks/useErrorText'
import { CONSOLE_BRAND_THEME, type PreviewSurface } from '@/ee/lib/organizations/console-routes'
import type { BrandPictures } from '@/ee/services/organization-settings.service'
import { helpCenterUrl } from '@/lib/brand/links'
import { ArrowRightIcon, LockIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { PanelList, PanelToggle, Segmented } from '@rerun/ui/primitives'

import { CoworkerImages } from './CoworkerImages'
import { BRAND_NAME_REFUSED, brandProblems, coworkerImageProblem, readIcon, type IconProblem } from './input'
import { Heading, Page, Section } from './parts'
import { PreviewCompare } from './PreviewCompare'
import { SignInPanelField } from './SignInPanelField'
import { SquareLogo } from './SquareLogo'
import type { BrandFields, ConsoleResult, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'
import { useUnsavedGuard } from './useUnsavedGuard'
import { WordmarkField, type WordmarkSide } from './WordmarkField'

type BrandViewProps = {
    // What is saved. The view starts again from it when it changes.
    fields: BrandFields
    // The brand its previews start from.
    brand: Brand
    iconUrl: string | null
    coworkerImages: OrganizationCoworkerImage[]
    chiefOfStaffImageUrl: string | null
    pictures: BrandPictures
    block: WriteBlock | null
    passwordSignIn?: { on: boolean; onChange: (on: boolean) => void }
    // `color` is a full hex or an empty string, the other fields are trimmed.
    onSave: (fields: BrandFields, icon: File | null, images: CoworkerImagesDraft | null, pictures: BrandPicturesDraft | null) => Promise<ConsoleResult>
}

// A picture added and not saved yet: its file, and an address of this page to show it.
type DraftImage = { id: string; name: string; url: string; file?: File }

// What a save writes of the coworker images: the library in its order, an image added carrying its
// file, and the Chief of Staff's new picture, `initials` to go back to them, null for no change.
export type CoworkerImagesDraft = { library: { id: string; name: string; file?: File }[]; chiefOfStaff: File | 'initials' | null }

// A brand picture of the page: the address it shows at, and its file until it is saved.
type DraftPicture = { url: string; file?: File } | null
// `full`: the full logo is picked, its versions given or not yet.
type Pictures = { full: boolean; light: DraftPicture; dark: DraftPicture; panel: SignInPanel['kind']; image: DraftPicture }

// What a save writes of the full logo and the sign-in half: each picture a file to host, the address
// already saved, or null to take it away.
export type BrandPicturesDraft = { wordmarkLight: File | string | null; wordmarkDark: File | string | null; signInPanel: SignInPanel['kind']; signInImage: File | string | null }

const savedPicture = (url: string | null): DraftPicture => (url ? { url } : null)
const picturesOf = ({ wordmarkLight, wordmarkDark, signInPanel, signInImageUrl }: BrandPictures): Pictures => ({
    full: hasWordmark({ wordmark: { light: wordmarkLight, dark: wordmarkDark } }),
    light: savedPicture(wordmarkLight),
    dark: savedPicture(wordmarkDark),
    panel: signInPanel,
    image: savedPicture(signInImageUrl),
})
const picturesSignature = ({ light, dark, panel, image }: Pictures) => JSON.stringify([light?.url, dark?.url, panel, image?.url])
const pictureOut = (picture: DraftPicture) => picture?.file ?? picture?.url ?? null

const librarySignature = (images: { id: string; name: string }[]) => JSON.stringify(images.map(({ id, name }) => [id, name.trim()]))
const fileName = (file: File) => file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40)

const FORM_ID = 'organization-brand'
const PICKER_START = '#888888'

export function BrandView({ fields: saved, brand, iconUrl, coworkerImages, chiefOfStaffImageUrl, pictures: savedPictureSettings, block, passwordSignIn, onSave }: BrandViewProps) {
    const t = useTranslations('organization.brand')
    const errorText = useErrorText()
    const blockReason = useBlockReason(block)
    const [draft, setDraft] = useState(saved)
    const [icon, setIcon] = useState<{ file: File; url: string } | null>(null)
    const [iconProblem, setIconProblem] = useState<IconProblem | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    const tImages = useTranslations('organization.brand.images')
    const tSurfaces = useTranslations('organization.theme.surfaces')
    const savedImages = coworkerImages.map(image => ({ id: image.id, name: image.name, url: image.url }))
    const [images, setImages] = useState<DraftImage[]>(savedImages)
    const [imageProblem, setImageProblem] = useState<string | null>(null)
    const [chiefOfStaff, setChiefOfStaff] = useState<{ file: File; url: string } | 'initials' | null>(null)
    const savedPictures = picturesOf(savedPictureSettings)
    const [pictures, setPictures] = useState(savedPictures)
    const [wordmarkProblem, setWordmarkProblem] = useState<string | null>(null)
    const [signInProblem, setSignInProblem] = useState<string | null>(null)
    const [surface, setSurface] = useState<PreviewSurface>('app')

    const savedKey = JSON.stringify([saved, coworkerImages, chiefOfStaffImageUrl, picturesSignature(savedPictures)])
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(saved)
        setImages(savedImages)
        setChiefOfStaff(null)
        setPictures(savedPictures)
    }

    // Every address made for a picked picture lives as long as the page: a removed image can come back
    // with Discard.
    const pickedUrls = useRef<string[]>([])
    useEffect(() => () => pickedUrls.current.forEach(url => URL.revokeObjectURL(url)), [])
    const urlOf = (file: File) => {
        const url = URL.createObjectURL(file)
        pickedUrls.current.push(url)
        return url
    }
    const chiefOfStaffUrl = typeof chiefOfStaff === 'object' ? chiefOfStaff?.url : undefined
    const shownChiefOfStaff = chiefOfStaff === 'initials' ? null : (chiefOfStaffUrl ?? chiefOfStaffImageUrl)
    const imagesDirty = chiefOfStaff !== null || librarySignature(images) !== librarySignature(savedImages)
    const picturesDirty = picturesSignature(pictures) !== picturesSignature(savedPictures)

    const problemOf = (file: File, accept?: string) => {
        const problem = coworkerImageProblem(file, accept)
        return problem && tImages(`problems.${problem}`, { name: file.name, max: LOGO_MAX_BYTES / (1024 * 1024) })
    }
    const addImages = (files: File[]) => {
        setError(null)
        const room = COWORKER_IMAGE_LIMIT - images.length
        const valid = files.filter(file => !coworkerImageProblem(file))
        const accepted = valid.slice(0, Math.max(0, room))
        const refused = files.find(file => coworkerImageProblem(file))
        setImageProblem(refused ? problemOf(refused) : valid.length > room ? errorText({ code: 'coworkerImageLimit', params: { max: COWORKER_IMAGE_LIMIT } }) : null)
        const stamp = Date.now().toString(36)
        setImages(current => [...current, ...accepted.map((file, index) => ({ id: `new-${stamp}-${index}`, name: fileName(file), url: urlOf(file), file }))])
    }
    const pickChiefOfStaff = (file: File | null) => {
        setError(null)
        if (!file) return setChiefOfStaff(chiefOfStaffImageUrl ? 'initials' : null)
        setImageProblem(problemOf(file))
        if (!coworkerImageProblem(file)) setChiefOfStaff({ file, url: urlOf(file) })
    }

    const pickedUrl = icon?.url
    useEffect(() => () => void (pickedUrl && URL.revokeObjectURL(pickedUrl)), [pickedUrl])

    // What a save would write, to tell a real change from a space typed after the name or a color
    // written another way.
    const clean = { ...(Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])) as BrandFields), color: normalizeHex(draft.color) ?? draft.color.trim() }
    const dirty = !!icon || imagesDirty || picturesDirty || JSON.stringify(clean) !== JSON.stringify({ ...saved, color: normalizeHex(saved.color) ?? saved.color })
    const problems = brandProblems(draft)
    const blocked = !!blockReason
    const guard = useUnsavedGuard(dirty)
    const color = normalizeHex(draft.color)
    const palette = brandPalette(color)
    const shownIcon = icon?.url ?? iconUrl
    const wordmark = { light: pictures.light?.url ?? null, dark: pictures.dark?.url ?? null }
    const signInPanel: SignInPanel = pictures.panel === 'image' ? { kind: 'image', url: pictures.image?.url ?? null } : { kind: pictures.panel }

    // A picture refused says why under its field and changes nothing.
    const pickPicture = (file: File, text: string | null, problem: (text: string | null) => void, keep: (picture: DraftPicture) => void) => {
        setError(null)
        problem(text)
        if (!text) keep({ url: urlOf(file), file })
    }
    const pickWordmark = (side: WordmarkSide, file: File) => {
        setSurface('app')
        const text = coworkerImageProblem(file, LOGO_ACCEPT) === 'type' ? t('iconProblems.type') : problemOf(file, LOGO_ACCEPT)
        pickPicture(file, text, setWordmarkProblem, picture => setPictures(current => ({ ...current, [side]: picture })))
    }
    const clearWordmark = (side: WordmarkSide) => {
        setWordmarkProblem(null)
        setPictures(current => ({ ...current, [side]: null }))
    }
    // Going back to the icon drops both versions.
    const pickWordmarkStyle = (full: boolean) => {
        setWordmarkProblem(null)
        setPictures(current => (full ? { ...current, full } : { ...current, full, light: null, dark: null }))
    }
    const pickSignInPanel = (panel: SignInPanel) => {
        setSurface('auth')
        setSignInProblem(null)
        setPictures(current => ({ ...current, panel: panel.kind }))
    }
    const pickSignInImage = (file: File) => {
        setSurface('auth')
        pickPicture(file, problemOf(file), setSignInProblem, picture => setPictures(current => ({ ...current, panel: 'image', image: picture })))
    }

    const set = (key: keyof BrandFields, value: string) => {
        setError(null)
        setDraft(current => ({ ...current, [key]: value }))
    }
    const problemText = (key: keyof BrandFields) => {
        const problem = problems[key]
        if (!problem) return undefined
        return problem === 'nameInvalid' ? t('nameInvalid', { list: BRAND_NAME_REFUSED }) : t(problem)
    }

    const pickIcon = async (file: File) => {
        const problem = await readIcon(file)
        setIconProblem(problem)
        if (!problem) setIcon({ file, url: URL.createObjectURL(file) })
    }

    const discard = () => {
        setDraft(saved)
        setImages(savedImages)
        setChiefOfStaff(null)
        setImageProblem(null)
        setPictures(savedPictures)
        setWordmarkProblem(null)
        setSignInProblem(null)
        setIcon(null)
        setIconProblem(null)
        setError(null)
    }

    const save = async (event: FormEvent) => {
        event.preventDefault()
        if (!dirty || blocked || saving || Object.keys(problems).length > 0) return
        setSaving(true)
        setError(null)
        const imagesDraft = imagesDirty ? { library: images.map(({ id, name, file }) => ({ id, name: name.trim(), file })), chiefOfStaff: chiefOfStaff === 'initials' ? ('initials' as const) : (chiefOfStaff?.file ?? null) } : null
        const picturesDraft = picturesDirty ? { wordmarkLight: pictureOut(pictures.light), wordmarkDark: pictureOut(pictures.dark), signInPanel: pictures.panel, signInImage: pictureOut(pictures.image) } : null
        const result = await onSave({ ...clean, color: color ?? '' }, icon?.file ?? null, imagesDraft, picturesDraft)
        setSaving(false)
        if (!result.ok) return setError(errorText(result))
        setIcon(null)
    }

    const invalid = Object.keys(problems).length > 0
    const draftBrand: Brand = { ...brand, name: draft.name.trim() || saved.name, iconUrl: shownIcon, wordmark, signInPanel, color, chiefOfStaffImageUrl: shownChiefOfStaff, supportEmail: clean.supportEmail || null }

    return (
        <>
            <Page>
                <div className="space-y-10">
                    <Heading title={t('title')} meta={blockReason} />
                    <div className="space-y-3">
                        <div className="flex justify-end">
                            <Segmented
                                variant="compact"
                                label={t('previewSurface')}
                                value={surface}
                                onChange={setSurface}
                                options={[
                                    { value: 'app', label: tSurfaces('app') },
                                    { value: 'auth', label: tSurfaces('auth') },
                                ]}
                            />
                        </div>
                        <PreviewCompare surface={surface} brand={draftBrand} coworkerImageUrls={images.map(image => image.url)} />
                    </div>
                    <form id={FORM_ID} onSubmit={save} className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-10 md:grid-cols-2">
                        <Section title={t('identity')}>
                            <fieldset disabled={blocked} className="space-y-5 pt-4">
                                <Field label={t('icon')} helperText={t('iconHint')} error={iconProblem ? t(`iconProblems.${iconProblem.kind}`, { width: iconProblem.width, height: iconProblem.height }) : undefined}>
                                    <FileDropzone onFiles={files => pickIcon(files[0])} accept={LOGO_ACCEPT} disabled={blocked} overlayLabel="">
                                        {({ inputId }) => (
                                            <label htmlFor={inputId} className={cn('group flex w-fit items-center gap-4 text-sm font-medium', blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer')}>
                                                <SquareLogo name={draft.name || saved.name} iconUrl={shownIcon} className="size-16 rounded-2xl" />
                                                <span className="underline-offset-4 group-hover:underline">{shownIcon ? t('iconReplace') : t('iconUpload')}</span>
                                            </label>
                                        )}
                                    </FileDropzone>
                                </Field>
                                <WordmarkField full={pictures.full} wordmark={wordmark} disabled={blocked} error={wordmarkProblem ?? undefined} onStyle={pickWordmarkStyle} onPick={pickWordmark} onClear={clearWordmark} />
                                <Field label={t('name')} htmlFor="brand-name" error={problemText('name')}>
                                    <Input id="brand-name" value={draft.name} aria-invalid={!!problems.name || undefined} onChange={event => set('name', event.target.value)} />
                                </Field>
                                <Field label={t('color')} htmlFor="brand-color" helperText={palette.guarded ? t('guarded', { status: palette.guarded }) : t('colorHint')} error={problemText('color')}>
                                    <div className="relative">
                                        <input
                                            type="color"
                                            aria-label={t('colorPicker')}
                                            value={color ?? PICKER_START}
                                            onChange={event => set('color', event.target.value)}
                                            className={cn('absolute start-2 top-1/2 size-6 -translate-y-1/2 cursor-pointer appearance-none overflow-hidden rounded-md border-0 bg-transparent p-0 disabled:cursor-not-allowed [&::-moz-color-swatch]:rounded-md [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0', !color && 'opacity-40')}
                                        />
                                        <Input id="brand-color" autoComplete="off" spellCheck={false} placeholder={t('colorClear')} value={draft.color} aria-invalid={!!problems.color || undefined} onChange={event => set('color', event.target.value.trim())} className="px-10 font-mono" />
                                        {draft.color && !blocked && (
                                            <Button type="button" variant="ghost" size="icon" aria-label={t('colorClear')} onClick={() => set('color', '')} className="absolute top-1/2 end-1 -translate-y-1/2 text-muted-foreground">
                                                <XIcon />
                                            </Button>
                                        )}
                                    </div>
                                </Field>
                            </fieldset>
                        </Section>
                        <Section title={t('signIn.title')}>
                            <Field error={signInProblem ?? undefined}>
                                <SignInPanelField panel={signInPanel} imageUrl={pictures.image?.url ?? null} color={color} disabled={blocked} onChange={pickSignInPanel} onPickImage={pickSignInImage} />
                            </Field>
                            {passwordSignIn && (
                                <PanelList>
                                    <PanelToggle icon={LockIcon} title={t('signIn.password.title')} description={t('signIn.password.description')} checked={passwordSignIn.on} onCheckedChange={passwordSignIn.onChange} disabled={blocked} />
                                </PanelList>
                            )}
                        </Section>
                        <Section title={t('themeLink.title')}>
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                                <p className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">{t('themeLink.description')}</p>
                                <Button asChild variant="outline">
                                    <Link href={CONSOLE_BRAND_THEME}>
                                        {t('themeLink.open')}
                                        <ArrowRightIcon className="rtl:rotate-180" />
                                    </Link>
                                </Button>
                            </div>
                        </Section>
                        <Section title={t('contact')}>
                            <fieldset disabled={blocked} className="space-y-5 pt-4">
                                <Field label={t('support')} htmlFor="brand-support" helperText={t('supportHint')} error={problemText('supportEmail')}>
                                    <Input id="brand-support" type="email" placeholder={t('supportPlaceholder')} value={draft.supportEmail} aria-invalid={!!problems.supportEmail || undefined} onChange={event => set('supportEmail', event.target.value)} />
                                </Field>
                                <LinkField name="docsUrl" label={t('docs')} placeholder={helpCenterUrl(brand) ?? undefined} value={draft.docsUrl} error={problemText('docsUrl')} onChange={value => set('docsUrl', value)} />
                            </fieldset>
                        </Section>
                        <Section title={t('legal')}>
                            <fieldset disabled={blocked} className="space-y-5 pt-4">
                                <LinkField name="termsUrl" label={t('terms')} value={draft.termsUrl} error={problemText('termsUrl')} onChange={value => set('termsUrl', value)} />
                                <LinkField name="privacyUrl" label={t('privacy')} value={draft.privacyUrl} error={problemText('privacyUrl')} onChange={value => set('privacyUrl', value)} />
                            </fieldset>
                        </Section>
                        <Section title={t('billing')}>
                            <fieldset disabled={blocked} className="space-y-5 pt-4">
                                <LinkField name="billingUrl" label={t('paymentPage')} hint={t('paymentPageHint')} value={draft.billingUrl} error={problemText('billingUrl')} onChange={value => set('billingUrl', value)} />
                            </fieldset>
                        </Section>
                    </form>
                    <CoworkerImages
                        images={images.map(({ id, name, url }) => ({ id, name, imageUrl: url }))}
                        chiefOfStaffImageUrl={shownChiefOfStaff}
                        disabled={blocked}
                        problem={imageProblem}
                        onAdd={addImages}
                        onRename={(id, name) => setImages(current => current.map(image => (image.id === id ? { ...image, name } : image)))}
                        onRemove={id => setImages(current => current.filter(image => image.id !== id))}
                        onChiefOfStaffImage={pickChiefOfStaff}
                    />
                </div>
                <UnsavedChangesBar dirty={dirty} saving={saving} error={error} form={FORM_ID} saveDisabled={invalid} disabledReason={blockReason} onDiscard={discard} />
            </Page>
            <ConfirmDialog open={guard.asking} onOpenChange={open => !open && guard.stay()} title={t('leave.title')} description={t('leave.description')} confirmLabel={t('leave.confirm')} cancelLabel={t('leave.stay')} onConfirm={guard.leave} />
        </>
    )
}

function LinkField({ name, label, hint, placeholder = 'https://', value, error, onChange }: { name: keyof BrandFields; label: string; hint?: string; placeholder?: string; value: string; error?: string; onChange: (value: string) => void }) {
    return (
        <Field label={label} optional htmlFor={`brand-${name}`} helperText={hint} error={error}>
            <Input id={`brand-${name}`} inputMode="url" placeholder={placeholder} value={value} aria-invalid={!!error || undefined} onChange={event => onChange(event.target.value)} />
        </Field>
    )
}

export function BrandSkeleton() {
    const t = useTranslations('organization.brand')
    const sections = [
        { title: t('identity'), fields: [t('icon'), t('name'), t('color')] },
        { title: t('contact'), fields: [t('support'), t('docs')] },
        { title: t('legal'), fields: [t('terms'), t('privacy')] },
        { title: t('billing'), fields: [t('paymentPage')] },
    ]
    return (
        <Page>
            <div className="space-y-10">
                <Heading title={t('title')} />
                <Skeleton className="aspect-[1.9] w-full rounded-xl" />
                <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-10 md:grid-cols-2">
                    {sections.map(({ title, fields }) => (
                        <Section key={title} title={title}>
                            <div className="space-y-5 pt-4">
                                {fields.map(label => (
                                    <div key={label} className="space-y-2">
                                        <p className="text-sm font-medium">{label}</p>
                                        <Skeleton className="h-10 w-full rounded-lg" />
                                    </div>
                                ))}
                            </div>
                        </Section>
                    ))}
                </div>
            </div>
        </Page>
    )
}
