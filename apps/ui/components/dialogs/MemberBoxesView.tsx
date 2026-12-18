'use client'

import type { WorkspaceMember } from '@/app/api/_actions/members.actions'
import type { MemberAccessView, MemberBoxAccess } from '@/app/api/_actions/space-access.actions'
import type { BoxAccess } from '@/app/api/_auth/access'
import type { BoxScope } from '@/app/api/_auth/box-scope'
import { OPTION_LIST_CLASS, OptionWithDescription, useAccessOptions } from '@/components/dialogs/AccessLevelOption'
import { personLabel, useBoxAccessCopy } from '@/components/dialogs/access-person'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { PanelList, PanelScroller, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton, SkeletonPanelRows } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { AuthorProfile } from '@/lib/chat/message-author'
import { ShieldCheckIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

const EVERYONE = 'everyone'

export type MemberBoxesViewProps = {
    member: WorkspaceMember
    profile: AuthorProfile | null
    // Null while it loads.
    access: MemberAccessView | null
    viewerIsAdmin: boolean
    // The scope switch is a member's setting (`members.manage`), the levels are the Boxes' (`boxes.access`).
    canSetScope: boolean
    busy: boolean
    onScopeChange: (scope: BoxScope) => void
    onLevelChange: (box: MemberBoxAccess, level: BoxAccess) => void
    onRestrict: (box: MemberBoxAccess) => void
}

// Every Box seen from one person: the same rows as the Box access dialog, from the other side.
export function MemberBoxesView({ member, profile, access, viewerIsAdmin, canSetScope, busy, onScopeChange, onLevelChange, onRestrict }: MemberBoxesViewProps) {
    const t = useTranslations('dialogs.members.boxes')
    const copy = useBoxAccessCopy()
    const { title } = personLabel(profile, member.email, copy.teammate)
    const readOnlyReason = viewerIsAdmin ? undefined : copy.adminOnly
    const scopeReadOnlyReason = canSetScope ? undefined : copy.adminOnly
    // Opening every Box is free; closing them asks first.
    const [confirmingAssigned, setConfirmingAssigned] = useState(false)

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {!access ? (
                <MemberBoxesSkeleton />
            ) : access.reachesEveryBox ? (
                <PanelScroller className="p-4">
                    <Alert>
                        <ShieldCheckIcon />
                        <AlertDescription>{t('adminsSeeAll')}</AlertDescription>
                    </Alert>
                </PanelScroller>
            ) : (
                <PanelScroller className="space-y-6 p-4">
                    <PanelToggle
                        title={t('sharedField')}
                        description={access.boxScope === 'all' ? t('sharedAll') : t('sharedAssigned')}
                        checked={access.boxScope === 'all'}
                        disabled={busy}
                        disabledReason={scopeReadOnlyReason}
                        onCheckedChange={checked => (checked ? onScopeChange('all') : setConfirmingAssigned(true))}
                    />
                    <ConfirmDialog
                        open={confirmingAssigned}
                        onOpenChange={setConfirmingAssigned}
                        title={t('limit.title', { person: title })}
                        description={copy.scopeOutcome}
                        confirmLabel={t('limit.confirm')}
                        confirmVariant="default"
                        onConfirm={() => onScopeChange('assigned')}
                    />

                    <PanelSection label={t('group')}>
                        {access.boxes.length === 0 ? (
                            <p className="rounded-xl bg-muted/50 px-3 py-5 text-center text-xs text-muted-foreground">{t('empty')}</p>
                        ) : (
                            <PanelList>
                                {access.boxes.map(box => (
                                    <MemberBoxRow key={box.spaceId} box={box} boxScope={access.boxScope} personName={title} readOnlyReason={readOnlyReason} busy={busy} onLevelChange={level => onLevelChange(box, level)} onRestrict={() => onRestrict(box)} />
                                ))}
                            </PanelList>
                        )}
                    </PanelSection>
                </PanelScroller>
            )}
        </div>
    )
}

type MemberBoxRowProps = {
    box: MemberBoxAccess
    boxScope: BoxScope
    personName: string
    readOnlyReason: string | undefined
    busy: boolean
    onLevelChange: (level: BoxAccess) => void
    onRestrict: () => void
}

function MemberBoxRow({ box, boxScope, personName, readOnlyReason, busy, onLevelChange, onRestrict }: MemberBoxRowProps) {
    const t = useTranslations('dialogs.members.boxes')
    const tBoxAccess = useTranslations('dialogs.boxAccess')
    const copy = useBoxAccessCopy()
    const accessOptions = useAccessOptions()
    const levelOptions: Record<BoxAccess | typeof EVERYONE, { label: string; description: string }> = { everyone: { label: t('everyone.label'), description: t('everyone.description') }, ...accessOptions }
    const [confirmingRestrict, setConfirmingRestrict] = useState(false)
    const [confirmingNone, setConfirmingNone] = useState(false)
    const name = box.name || tBoxAccess('unnamedBox')
    const noneOutcome = copy.levelOutcome(box, boxScope)
    const fromEveryone = box.source === 'workspace'
    const value = fromEveryone ? EVERYONE : box.access

    return (
        <PanelRow
            title={name}
            description={box.visibility === 'restricted' ? t('coworkersRestricted', { count: box.agentCount }) : t('coworkers', { count: box.agentCount })}
            actions={
                <TooltipDisabledReason reason={readOnlyReason}>
                    <Select value={value} onValueChange={next => (next === 'none' && noneOutcome ? setConfirmingNone(true) : onLevelChange(next as BoxAccess))} disabled={!!readOnlyReason || busy}>
                        <SelectTrigger size="sm" className="w-32 shrink-0" aria-label={t('accessTo', { box: name })}>
                            <SelectValue>{levelOptions[value].label}</SelectValue>
                        </SelectTrigger>
                        <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                            {fromEveryone ? (
                                <SelectItem value={EVERYONE} disabled>
                                    <OptionWithDescription {...levelOptions.everyone} />
                                </SelectItem>
                            ) : (
                                <SelectItem value="none">
                                    <OptionWithDescription {...levelOptions.none} />
                                </SelectItem>
                            )}
                            <SelectItem value="use">
                                <OptionWithDescription {...levelOptions.use} />
                            </SelectItem>
                            <SelectItem value="manage">
                                <OptionWithDescription {...levelOptions.manage} />
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </TooltipDisabledReason>
            }
        >
            {box.visibility === 'workspace' && (
                <TooltipDisabledReason reason={readOnlyReason} className="self-start">
                    <Button variant="link" size="xs" className="h-auto self-start p-0 text-xs" disabled={!!readOnlyReason || busy} onClick={() => setConfirmingRestrict(true)}>
                        {t('restrictBox')}
                    </Button>
                </TooltipDisabledReason>
            )}
            <ConfirmDialog
                open={confirmingRestrict}
                onOpenChange={setConfirmingRestrict}
                title={t('restrict.title', { box: name })}
                description={t('restrict.description', { person: personName })}
                confirmLabel={t('restrict.confirm')}
                confirmVariant="default"
                onConfirm={onRestrict}
            />
            {noneOutcome && (
                <ConfirmDialog
                    open={confirmingNone}
                    onOpenChange={setConfirmingNone}
                    title={t('removeAccess.title', { box: name })}
                    description={noneOutcome}
                    confirmLabel={t('removeAccess.confirm')}
                    onConfirm={() => onLevelChange('none')}
                />
            )}
        </PanelRow>
    )
}

function MemberBoxesSkeleton() {
    return (
        <div className="space-y-6 p-4">
            <div className="flex items-center justify-between gap-4">
                <div className="space-y-1.5">
                    <Skeleton className="h-3 w-40" />
                    <Skeleton className="h-3 w-48" />
                </div>
                <Skeleton className="h-[22px] w-10 rounded-full" />
            </div>
            <div className="space-y-2">
                <Skeleton className="h-3 w-14" />
                <SkeletonPanelRows rows={4} className="p-0" />
            </div>
        </div>
    )
}
