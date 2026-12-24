'use client'

import { useCan } from '@/hooks/useCan'
import { useErrorText } from '@/hooks/useErrorText'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import type { ActionResult } from '@/app/api/_actions/space.actions'
import { updatePublishPolicyAction } from '@/app/api/_actions/publish.actions'
import { updateWorkspaceAction } from '@/app/api/_actions/workspace.actions'
import { PublishPolicyField, usePublishPolicyDraft } from '@/components/published/PublishPolicyField'
import { TimezoneCombobox } from '@/components/agent/TimezoneCombobox'
import { DeleteWorkspaceField } from '@/components/settings/DeleteWorkspaceField'
import { WorkspaceLogoPicker } from '@/components/settings/WorkspaceLogoPicker'
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { getBlobByFile } from '@/lib/blobs/catalog'
import { ClockIcon, GlobeIcon } from '@/lib/icons'
import { WORKSPACE_NAME_MAX } from '@/lib/naming/workspace-name'
import { logoLinkImageUrl, NO_LOGO_FOUND, readLogoLink, type LogoLink } from '@/lib/workspace/logo-input'
import { useSession } from '@/supabase/session/SessionProvider'
import { DEFAULT_LOCALE, isStableLocale, localeNativeName, stableLocales, type Locale } from '@rerun/i18n'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { Appear } from '@rerun/ui/motion'
import { PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

type FormValues = { name: string }

// `current` keeps the icon the workspace already has, which can be a company favicon rather than
// one of the illustrations. Sending no logo field for it is what stops a rename from replacing it.
type LogoDraft = { kind: 'current' } | { kind: 'blob'; file: string } | { kind: 'link'; link: LogoLink } | { kind: 'upload'; file: File; previewUrl: string }

// The General page of Settings, as a card of the workspace: who it is (logo, name), what its coworkers
// start from (language, time zone), whether their links may go public and, last, deleting it. Saving
// keeps the page open.
export function WorkspaceGeneralPage({ fallbackIconUrl, onClose }: { fallbackIconUrl?: string; onClose: () => void }) {
    const t = useTranslations('workspace.settings')
    const { workspace, refreshWorkspace } = useSession()
    const canEdit = useCan('workspace.settings')
    const canSetPolicy = useCan('publishing.public')
    const tErrors = useTranslations('errors')
    const policy = usePublishPolicyDraft(!!workspace)
    if (!workspace) return null

    const save = async (formData: FormData): Promise<ActionResult> => {
        const result = await updateWorkspaceAction(formData)
        if (!result.ok) return result
        if (canSetPolicy && policy.changed && policy.draft) {
            const saved = await updatePublishPolicyAction(policy.draft)
            if (!saved.ok) return saved
            await policy.reload()
        }
        await refreshWorkspace()
        return result
    }

    const policyField = policy.settings ? <PublishPolicyField value={policy.draft} onChange={policy.setDraft} publicLinks={policy.settings.publicLinks} workspaceName={workspace.name || t('fallbackName')} disabledReason={canSetPolicy ? undefined : tErrors('missingPermission')} /> : null
    const extra = (
        <>
            {policyField}
            <PanelSection label={t('delete.section')}>
                <PanelList>
                    <DeleteWorkspaceField workspaceName={workspace.name} onOpenBilling={onClose} />
                </PanelList>
            </PanelSection>
        </>
    )

    return (
        <WorkspaceSettingsForm
            workspace={workspace}
            fallbackIconUrl={fallbackIconUrl}
            onSave={save}
            extra={extra}
            extraDirty={policy.changed}
            onDiscardExtra={() => policy.settings && policy.setDraft(policy.settings.policy)}
            showLanguage
            disabledReason={canEdit ? undefined : t('adminOnly')}
        />
    )
}

function WorkspaceSettingsForm({
    workspace,
    fallbackIconUrl,
    onSave,
    extra,
    extraDirty = false,
    onDiscardExtra,
    showLanguage = false,
    disabledReason,
}: {
    workspace: { name: string | null; icon_url: string | null; locale?: string; timezone?: string | null }
    fallbackIconUrl?: string
    onSave: (formData: FormData) => Promise<ActionResult>
    extra?: ReactNode
    extraDirty?: boolean
    onDiscardExtra?: () => void
    showLanguage?: boolean
    disabledReason?: string
}) {
    const t = useTranslations('workspace.settings')
    const errorText = useErrorText()
    const schema = useMemo(() => z.object({ name: z.string().trim().min(1, t('nameRequired')).max(WORKSPACE_NAME_MAX, t('nameTooLong', { max: WORKSPACE_NAME_MAX })) }), [t])
    const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { name: workspace.name ?? '' } })
    const {
        formState: { isSubmitting },
    } = form
    const name = form.watch('name')

    const [logo, setLogo] = useState<LogoDraft>({ kind: 'current' })
    const savedLocale: Locale = isStableLocale(workspace.locale) ? workspace.locale : DEFAULT_LOCALE
    const savedTimezone = workspace.timezone ?? ''
    const [locale, setLocale] = useState<Locale>(savedLocale)
    const [timezone, setTimezone] = useState(savedTimezone)
    const [linkInput, setLinkInput] = useState('')
    const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
    const [brokenPreviewSrc, setBrokenPreviewSrc] = useState<string | null>(null)

    const uploadPreviewUrl = logo.kind === 'upload' ? logo.previewUrl : null
    useEffect(() => {
        if (!uploadPreviewUrl) return
        return () => URL.revokeObjectURL(uploadPreviewUrl)
    }, [uploadPreviewUrl])

    const currentSrc = workspace.icon_url ?? ''
    const logoSrc = logoDraftSrc(logo, currentSrc)
    const linkBroken = logo.kind === 'link' && brokenSrc === logoSrc
    const previewSrc = linkBroken ? currentSrc : logoSrc
    const shownPreviewSrc = previewSrc && brokenPreviewSrc !== previewSrc ? previewSrc : fallbackIconUrl
    const selectedBlobUrl = logo.kind === 'blob' ? getBlobByFile(logo.file)?.url : logo.kind === 'current' ? currentSrc : undefined

    const dirty = name.trim() !== (workspace.name ?? '') || logo.kind !== 'current' || (showLanguage && (locale !== savedLocale || timezone !== savedTimezone)) || extraDirty

    const discard = () => {
        form.reset({ name: workspace.name ?? '' })
        setLogo({ kind: 'current' })
        setLinkInput('')
        setBrokenSrc(null)
        setLocale(savedLocale)
        setTimezone(savedTimezone)
        onDiscardExtra?.()
    }

    const changeLink = (value: string) => {
        setLinkInput(value)
        const link = readLogoLink(value)
        if (link) setLogo({ kind: 'link', link })
        else if (logo.kind === 'link') setLogo({ kind: 'current' })
    }

    const upload = (file: File) => {
        setLinkInput('')
        setLogo({ kind: 'upload', file, previewUrl: URL.createObjectURL(file) })
    }

    const pickBlob = (file: string) => {
        setLinkInput('')
        setLogo({ kind: 'blob', file })
    }

    const onSubmit = form.handleSubmit(async values => {
        if (disabledReason) return
        const formData = new FormData()
        formData.set('name', values.name)
        if (logo.kind === 'blob') formData.set('iconFile', logo.file)
        if (logo.kind === 'link') formData.set('logoLink', linkInput)
        if (logo.kind === 'upload') formData.set('logoFile', logo.file)
        if (showLanguage) formData.set('locale', locale)
        if (showLanguage && timezone) formData.set('timezone', timezone)

        const result = await onSave(formData)
        // The page stays open: the logo just saved is now the current one, never sent again.
        if (result.ok) {
            setLogo({ kind: 'current' })
            setLinkInput('')
            return
        }
        // The favicon service answers an unknown domain with a placeholder globe the browser shows
        // happily, so only the server can tell the link found nothing.
        if (logo.kind === 'link' && result.error === NO_LOGO_FOUND) setBrokenSrc(logoSrc)
        else form.setError('root', { message: errorText(result) })
    })

    return (
        <Form {...form}>
            <form onSubmit={onSubmit} className="flex max-h-full min-h-0 flex-1 flex-col">
                <div className="flex flex-col gap-8 px-4 pt-2 pb-8">
                    <PanelSection label={t('identity')} description={t('identityHint')}>
                        <PanelList>
                            <div className="flex flex-wrap items-start gap-4 p-4">
                                <WorkspaceLogoPicker
                                    src={shownPreviewSrc}
                                    onBroken={() => setBrokenPreviewSrc(previewSrc)}
                                    selectedBlobUrl={selectedBlobUrl}
                                    onPickBlob={pickBlob}
                                    linkInput={linkInput}
                                    onLinkChange={changeLink}
                                    linkImageSrc={logo.kind === 'link' && !linkBroken ? logoSrc : null}
                                    linkError={linkBroken ? t('noLogoFound') : undefined}
                                    onUpload={upload}
                                    disabled={!!disabledReason}
                                />
                                <FormField
                                    control={form.control}
                                    name="name"
                                    render={({ field }) => (
                                        <FormItem className="min-w-48 flex-1">
                                            <FormControl>
                                                <Input label={t('name')} required placeholder={t('namePlaceholder')} {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            </div>
                            <Appear preset="collapse" show={linkBroken} initial={false}>
                                <p className="px-4 pb-3 text-xs text-destructive">{t('noLogoFound')}</p>
                            </Appear>
                        </PanelList>
                    </PanelSection>

                    {showLanguage && (
                        <PanelSection label={t('coworkers')} description={t('coworkersHint')}>
                            <PanelList>
                                <PanelRow icon={GlobeIcon} title={t('language')} description={t('languageHint')} actions={<CoworkersLanguageSelect value={locale} onChange={setLocale} />} />
                                <PanelRow
                                    icon={ClockIcon}
                                    title={t('timeZone')}
                                    description={t('timeZoneHint')}
                                    actions={
                                        <div className="w-56 max-w-full">
                                            <TimezoneCombobox value={timezone} onChange={setTimezone} placeholder="UTC" />
                                        </div>
                                    }
                                />
                            </PanelList>
                        </PanelSection>
                    )}

                    {extra}
                </div>

                {/* The page scrolls as a whole: the bar floats at the bottom of it. */}
                <UnsavedChangesBar dirty={dirty} saving={isSubmitting} error={form.formState.errors.root?.message} saveDisabled={!name.trim()} disabledReason={disabledReason} onDiscard={discard} />
            </form>
        </Form>
    )
}

function CoworkersLanguageSelect({ value, onChange }: { value: Locale; onChange: (locale: Locale) => void }) {
    const t = useTranslations('workspace.settings')
    return (
        <Select value={value} onValueChange={next => onChange(next as Locale)}>
            <SelectTrigger aria-label={t('language')} className="w-56 max-w-full">
                <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
                {stableLocales().map(locale => (
                    <SelectItem key={locale} value={locale} lang={locale}>
                        {localeNativeName(locale)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

function logoDraftSrc(logo: LogoDraft, currentSrc: string): string {
    switch (logo.kind) {
        case 'current':
            return currentSrc
        case 'blob':
            return getBlobByFile(logo.file)?.url ?? currentSrc
        case 'link':
            return logoLinkImageUrl(logo.link)
        case 'upload':
            return logo.previewUrl
    }
}
