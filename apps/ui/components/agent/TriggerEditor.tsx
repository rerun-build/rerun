'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { createTriggerAction, deleteTriggerAction, getTriggerAction, rotateTriggerTokenAction, updateTriggerAction } from '@/app/api/_actions/agent-routines.actions'
import { PanelDeleteButton, PanelEditorBody, PanelEditorFooter, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { TaskNotifyField } from '@/components/agent/TaskNotifyField'
import { RunModelField, useRunModel } from '@/components/agent/RunModelField'
import { TriggerUrlField } from '@/components/agent/TriggerUrlField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SkeletonRows } from '@/components/ui/skeleton'
import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { MarkdownTextarea } from '@/components/ui/markdown-textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineTrigger, EngineTriggerMethod } from '@/lib/engine/types'
import { HistoryIcon, ShieldCheckIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { conversationKeyTemplateSchema, type TriggerVerification } from '@rerun/contracts'
import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react'

const ALL_METHODS: EngineTriggerMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const DEFAULT_METHODS: EngineTriggerMethod[] = ['POST']
const HEADER_NAME_RE = /^[A-Za-z0-9_-]{1,100}$/
const DEFAULT_TOKEN_FIELD = 'token'
const DEFAULT_JWT_HEADER = 'Authorization'
const TRUST_FOLD = clippedWhileMoving(MOTION.collapse)
const CONVERSATION_KEY_EXAMPLE = '{repository.full_name}#{issue.number}'

type VerificationMode = 'none' | TriggerVerification['mode']
// `header` is the signature header in HMAC and the token header in JWT; `trusted` only counts with a mode.
type VerificationDraft = { mode: VerificationMode; secret: string; header: string; prefix: string; field: string; issuer: string; audience: string; trusted: boolean }

const NO_VERIFICATION: VerificationDraft = { mode: 'none', secret: '', header: '', prefix: '', field: DEFAULT_TOKEN_FIELD, issuer: '', audience: '', trusted: false }

function draftOf(verification: TriggerVerification | null, trusted: boolean): VerificationDraft {
    if (!verification) return NO_VERIFICATION
    const base = { ...NO_VERIFICATION, secret: verification.secret, trusted }
    if (verification.mode === 'hmac') return { ...base, mode: 'hmac', header: verification.header, prefix: verification.prefix }
    if (verification.mode === 'jwt') return { ...base, mode: 'jwt', header: verification.header, issuer: verification.issuer ?? '', audience: verification.audience ?? '' }
    return { ...base, mode: 'body-token', field: verification.field }
}

function verificationOf(draft: VerificationDraft): TriggerVerification | null {
    if (draft.mode === 'none') return null
    if (draft.mode === 'hmac') return { mode: 'hmac', secret: draft.secret, header: draft.header.trim(), prefix: draft.prefix.trim() }
    if (draft.mode === 'jwt') return { mode: 'jwt', secret: draft.secret, header: draft.header.trim() || DEFAULT_JWT_HEADER, issuer: draft.issuer.trim() || null, audience: draft.audience.trim() || null }
    return { mode: 'body-token', secret: draft.secret, field: draft.field.trim() || DEFAULT_TOKEN_FIELD }
}

// HMAC and JWT read different headers: switching between them starts from the other one's default.
function headerFor(mode: VerificationMode, draft: VerificationDraft): string {
    if (mode === draft.mode) return draft.header
    if (mode === 'jwt') return DEFAULT_JWT_HEADER
    return draft.mode === 'jwt' ? '' : draft.header
}

const invalidHeader = (value: string) => value.trim() !== '' && !HEADER_NAME_RE.test(value.trim())
const invalidConversationKey = (value: string) => value.trim() !== '' && !conversationKeyTemplateSchema.safeParse(value).success

// The variables of the Vault entries attached to the coworker: the only secrets its engine can read.
function useCoworkerVaultVariables(agentId: string): string[] | null {
    const [variables, setVariables] = useState<string[] | null>(null)
    useEffect(() => {
        void readBootPartFor('agentVault', agentId).catch(() => null).then(vault => setVariables([...new Set((vault?.attached ?? []).flatMap(item => item.envKeys))].sort()))
    }, [agentId])
    return variables
}

type VerificationFieldsProps = { agentId: string; draft: VerificationDraft; onChange: (draft: VerificationDraft) => void; deliveryHeader: string; onDeliveryHeader: (value: string) => void; disabled: boolean }

function TriggerVerificationFields({ agentId, draft, onChange, deliveryHeader, onDeliveryHeader, disabled }: VerificationFieldsProps) {
    const t = useTranslations('agent.triggerEditor')
    const variables = useCoworkerVaultVariables(agentId)
    const set = (patch: Partial<VerificationDraft>) => onChange({ ...draft, ...patch })
    const detached = !!draft.secret && variables !== null && !variables.includes(draft.secret)
    const choices = detached ? [draft.secret, ...(variables ?? [])] : (variables ?? [])
    const modeHelper = { none: t('verificationNoneHelper'), hmac: t('verificationHmacHelper'), 'body-token': t('verificationBodyTokenHelper'), jwt: t('verificationJwtHelper') }[draft.mode]
    const secretHelper = detached ? t('secretDetached', { name: draft.secret }) : variables?.length === 0 ? t('secretNone') : t('secretHelper')

    return (
        <>
            <Field label={t('verification')} htmlFor="trigger-verification" helperText={modeHelper}>
                <Select value={draft.mode} onValueChange={mode => set({ mode: mode as VerificationMode, header: headerFor(mode as VerificationMode, draft) })} disabled={disabled}>
                    <SelectTrigger id="trigger-verification" className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="none">{t('verificationNone')}</SelectItem>
                        <SelectItem value="hmac">{t('verificationHmac')}</SelectItem>
                        <SelectItem value="body-token">{t('verificationBodyToken')}</SelectItem>
                        <SelectItem value="jwt">{t('verificationJwt')}</SelectItem>
                    </SelectContent>
                </Select>
            </Field>

            {draft.mode !== 'none' && (
                <Field label={draft.mode === 'jwt' ? t('publicKey') : t('secret')} htmlFor="trigger-secret" helperText={draft.mode === 'jwt' && !detached && variables?.length !== 0 ? t('publicKeyHelper') : secretHelper}>
                    <Select value={draft.secret} onValueChange={secret => set({ secret })} disabled={disabled || choices.length === 0}>
                        <SelectTrigger id="trigger-secret" className={cn('w-full', draft.secret && 'font-mono')} aria-invalid={detached || undefined}>
                            <SelectValue placeholder={t('secretPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                            {choices.map(name => (
                                <SelectItem key={name} value={name} className="font-mono">
                                    {name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
            )}

            {draft.mode === 'hmac' && (
                <>
                    <Input
                        label={t('signatureHeader')}
                        hideRequired
                        value={draft.header}
                        onChange={e => set({ header: e.target.value })}
                        disabled={disabled}
                        placeholder={t('signatureHeaderPlaceholder')}
                        aria-invalid={invalidHeader(draft.header) || undefined}
                        helperText={invalidHeader(draft.header) ? t('headerInvalid') : undefined}
                        className="h-8 text-sm font-mono"
                    />
                    <Input label={t('signaturePrefix')} optional value={draft.prefix} onChange={e => set({ prefix: e.target.value })} disabled={disabled} placeholder="sha256=" helperText={t('signaturePrefixHelper')} className="h-8 text-sm font-mono" />
                </>
            )}

            {draft.mode === 'body-token' && (
                <Input label={t('tokenField')} hideRequired value={draft.field} onChange={e => set({ field: e.target.value })} disabled={disabled} placeholder={DEFAULT_TOKEN_FIELD} helperText={t('tokenFieldHelper')} className="h-8 text-sm font-mono" />
            )}

            {draft.mode === 'jwt' && (
                <>
                    <Input
                        id="trigger-jwt-header"
                        label={t('jwtHeader')}
                        hideRequired
                        value={draft.header}
                        onChange={e => set({ header: e.target.value })}
                        disabled={disabled}
                        placeholder={DEFAULT_JWT_HEADER}
                        aria-invalid={invalidHeader(draft.header) || undefined}
                        helperText={invalidHeader(draft.header) ? t('headerInvalid') : t('jwtHeaderHelper')}
                        className="h-8 text-sm font-mono"
                    />
                    <Input id="trigger-jwt-issuer" label={t('jwtIssuer')} optional value={draft.issuer} onChange={e => set({ issuer: e.target.value })} disabled={disabled} helperText={t('jwtIssuerHelper')} className="h-8 text-sm font-mono" />
                    <Input id="trigger-jwt-audience" label={t('jwtAudience')} optional value={draft.audience} onChange={e => set({ audience: e.target.value })} disabled={disabled} helperText={t('jwtAudienceHelper')} className="h-8 text-sm font-mono" />
                </>
            )}

            <Input
                label={t('deliveryHeader')}
                optional
                value={deliveryHeader}
                onChange={e => onDeliveryHeader(e.target.value)}
                disabled={disabled}
                placeholder={t('deliveryHeaderPlaceholder')}
                aria-invalid={invalidHeader(deliveryHeader) || undefined}
                helperText={invalidHeader(deliveryHeader) ? t('headerInvalid') : t('deliveryHeaderHelper')}
                className="h-8 text-sm font-mono"
            />

            <AnimatePresence initial={false}>
                {draft.mode !== 'none' && (
                    <motion.div key="trusted" {...TRUST_FOLD}>
                        <PanelList>
                            <PanelToggle icon={ShieldCheckIcon} title={t('trusted')} description={t('trustedHelper')} checked={draft.trusted} disabled={disabled} onCheckedChange={trusted => set({ trusted })} data-testid="trigger-trusted" />
                        </PanelList>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    )
}

type TriggerEditorProps = {
    agentId: string
    slug?: string
    onDone: () => void
    onBack: () => void
    onShowHistory?: () => void
}

export function TriggerEditor({ agentId, slug, onDone, onBack, onShowHistory }: TriggerEditorProps) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agentId)
    const t = useTranslations('agent.triggerEditor')
    const errorText = useErrorText()
    const isEdit = !!slug
    const { pick, setPick, availableGroups, providerFor, agentModel, smartRoutingAvailable } = useRunModel(agentId)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = canManage ? undefined : boxManageReason
    const [loading, setLoading] = useState(isEdit)
    const [trigger, setTrigger] = useState<EngineTrigger | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [methods, setMethods] = useState<EngineTriggerMethod[]>(DEFAULT_METHODS)
    const [enabled, setEnabled] = useState(true)
    const [body, setBody] = useState('')
    const [verification, setVerification] = useState<VerificationDraft>(NO_VERIFICATION)
    const [deliveryHeader, setDeliveryHeader] = useState('')
    const [conversationKey, setConversationKey] = useState('')
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [rotating, setRotating] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!slug) return
        setLoading(true)
        getTriggerAction(agentId, slug)
            .then(loaded => {
                if (!loaded) return
                setTrigger(loaded)
                setName(loaded.name)
                setDescription(loaded.description ?? '')
                setMethods(loaded.methods.length ? loaded.methods : DEFAULT_METHODS)
                setEnabled(loaded.enabled ?? true)
                setPick({ connectionId: loaded.connectionId ?? null, model: loaded.model, smartRoute: loaded.smartRoute })
                setBody(loaded.body ?? '')
                setVerification(draftOf(loaded.verification, loaded.trusted))
                setDeliveryHeader(loaded.deliveryHeader ?? '')
                setConversationKey(loaded.conversationKey ?? '')
            })
            .finally(() => setLoading(false))
    }, [agentId, slug, setPick])

    const toggleMethod = useCallback((method: EngineTriggerMethod, checked: boolean) => {
        setMethods(current => {
            const next = checked ? [...current, method] : current.filter(m => m !== method)
            return next.length ? ALL_METHODS.filter(m => next.includes(m)) : current
        })
    }, [])

    // The trigger of an add-on: its setting switches it, and only the hub calls it. What it does stays to write.
    const managed = !!trigger?.managedBy

    const handleSave = useCallback(async () => {
        setSaving(true)
        setError(null)
        const provider = providerFor(pick)
        const runs = { body, connectionId: pick.connectionId, provider, model: pick.model, smartRouting: !!pick.smartRoute }
        if (slug && managed) {
            const saved = await updateTriggerAction(agentId, slug, runs)
            setSaving(false)
            return saved.success ? onDone() : setError(errorText(saved, t('saveFailed')))
        }
        const verified = verificationOf(verification)
        const checks = { verification: verified, trusted: !!verified && verification.trusted, deliveryHeader: deliveryHeader.trim() || null, conversationKey: conversationKey.trim() || null }
        const result = isEdit
            ? await updateTriggerAction(agentId, slug!, { description, methods, enabled, ...runs, ...checks })
            : await createTriggerAction(agentId, { name, description, methods, ...runs, ...checks })
        setSaving(false)
        if (!result.success) return setError(result.engineTooOld ? t('verificationNeedsUpdate') : errorText(result, t('saveFailed')))
        // An engine older than the fields drops them without a word: saying nothing would leave the
        // trigger open while the editor showed it checked.
        if ((checks.verification && !result.trigger?.verification) || (checks.trusted && !result.trigger?.trusted) || (checks.deliveryHeader && !result.trigger?.deliveryHeader)) return setError(t('verificationNeedsUpdate'))
        if (checks.conversationKey && !result.trigger?.conversationKey) return setError(t('conversationKeyNeedsUpdate'))
        onDone()
    }, [agentId, slug, isEdit, managed, name, description, methods, enabled, pick, body, verification, deliveryHeader, conversationKey, onDone, providerFor, t, errorText])

    const handleRotate = useCallback(async () => {
        if (!slug) return
        setRotating(true)
        setError(null)
        const result = await rotateTriggerTokenAction(agentId, slug)
        setRotating(false)
        if (result.success && result.trigger) setTrigger(result.trigger)
        else setError(errorText(result, t('rotateFailed')))
    }, [agentId, slug, t, errorText])

    const handleDelete = useCallback(async () => {
        if (!slug) return
        setDeleting(true)
        const result = await deleteTriggerAction(agentId, slug)
        setDeleting(false)
        if (result.success) onDone()
        else setError(errorText(result, t('deleteFailed')))
    }, [agentId, slug, onDone, t, errorText])

    if (loading) {
        return (
            <div className="p-3">
                <SkeletonRows rows={6} />
            </div>
        )
    }

    const headerReady = verification.mode === 'hmac' ? HEADER_NAME_RE.test(verification.header.trim()) : verification.mode !== 'jwt' || !invalidHeader(verification.header)
    const verificationReady = verification.mode === 'none' || (!!verification.secret && headerReady)
    const canSave = name.trim() && body.trim() && methods.length > 0 && verificationReady && !invalidHeader(deliveryHeader) && !invalidConversationKey(conversationKey)

    return (
        <PanelEditorShell>
            <PanelEditorHeader title={managed ? name : isEdit ? (canManage ? t('titleEdit') : t('titleReadOnly')) : t('titleNew')} onBack={onBack}>
                {isEdit && onShowHistory && (
                    <Button size="sm" variant="ghost" onClick={onShowHistory}>
                        <HistoryIcon className="size-3.5 me-1" /> {t('history')}
                    </Button>
                )}
            </PanelEditorHeader>
            <PanelEditorBody>
                {error && <p className="text-xs text-destructive">{error}</p>}
                {!managed && (
                    <>
                        <Input label={t('name')} helperText={isEdit ? t('nameLockedHelper') : t('nameHelper')} hideRequired value={name} onChange={e => setName(e.target.value)} disabled={isEdit} placeholder={t('namePlaceholder')} className="h-8 text-sm" />
                        <Input label={t('description')} hideRequired value={description} onChange={e => setDescription(e.target.value)} disabled={!canManage} placeholder={t('descriptionPlaceholder')} className="h-8 text-sm" />

                        {isEdit && trigger && <TriggerUrlField agentId={agentId} slug={trigger.slug} token={trigger.token} verified={verification.mode !== 'none' || !!trigger.unreadableVerification} rotating={rotating} onRotate={handleRotate} rotateDisabledReason={manageReason} />}

                        <Field label={t('methods')} helperText={methods.includes('GET') ? t('methodsGetHelper') : t('methodsHelper')}>
                            <div className="flex flex-wrap gap-3">
                                {ALL_METHODS.map(method => (
                                    <label key={method} className="flex items-center gap-1.5 text-xs cursor-pointer">
                                        <Checkbox size="sm" checked={methods.includes(method)} disabled={!canManage} onCheckedChange={checked => toggleMethod(method, checked === true)} />
                                        {method}
                                    </label>
                                ))}
                            </div>
                        </Field>

                        {trigger?.unreadableVerification && (
                            <Alert variant="warning">
                                <TriangleAlertIcon />
                                <AlertTitle>{t('verificationUnreadableTitle')}</AlertTitle>
                                <AlertDescription>{t('verificationUnreadable')}</AlertDescription>
                            </Alert>
                        )}

                        <TriggerVerificationFields agentId={agentId} draft={verification} onChange={setVerification} deliveryHeader={deliveryHeader} onDeliveryHeader={setDeliveryHeader} disabled={!canManage} />

                        <Input
                            label={t('conversationKey')}
                            optional
                            value={conversationKey}
                            onChange={e => setConversationKey(e.target.value)}
                            disabled={!canManage}
                            placeholder={CONVERSATION_KEY_EXAMPLE}
                            aria-invalid={invalidConversationKey(conversationKey) || undefined}
                            helperText={invalidConversationKey(conversationKey) ? t('conversationKeyInvalid') : t('conversationKeyHelper')}
                            className="h-8 text-sm font-mono"
                        />
                    </>
                )}

                <RunModelField id="trigger-model" value={pick} onChange={setPick} availableGroups={availableGroups} agentModel={agentModel} disabled={!canManage} helperText={t('modelHelper')} smartRoutingAvailable={smartRoutingAvailable} />

                {(isEdit || slug) && (
                    <PanelList>
                        {isEdit && !managed && <PanelToggle title={t('enabled')} checked={enabled} disabled={!canManage} onCheckedChange={setEnabled} />}
                        {slug && <TaskNotifyField agentId={agentId} source="trigger" slug={slug} />}
                    </PanelList>
                )}

                <MarkdownTextarea
                    label={t('prompt')}
                    dialogTitle={t('promptDialogTitle')}
                    helperText={t('promptHelper')}
                    value={body}
                    onChange={setBody}
                    disabled={!canManage}
                    className="text-xs min-h-32 font-mono"
                    placeholder={t('promptPlaceholder')}
                />

            </PanelEditorBody>
            <PanelEditorFooter>
                {isEdit && !managed && (
                    <TooltipDisabledReason reason={manageReason}>
                        <PanelDeleteButton
                            label={t('delete')}
                            busy={deleting}
                            disabled={!canManage}
                            onClick={handleDelete}
                            confirmTitle={name ? t('deleteConfirm', { name }) : t('deleteConfirmUnnamed')}
                            confirmDescription={t('deleteDescription')}
                        />
                    </TooltipDisabledReason>
                )}
                <TooltipDisabledReason reason={manageReason} className="flex-1">
                    <Button size="sm" className="flex-1" loading={saving} onClick={handleSave} disabled={!canSave || !canManage}>
                        {isEdit ? t('saveChanges') : t('create')}
                    </Button>
                </TooltipDisabledReason>
            </PanelEditorFooter>
        </PanelEditorShell>
    )
}
