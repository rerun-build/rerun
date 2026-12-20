'use client'

import type { WorkspaceInviteRow, WorkspaceMember } from '@/app/api/_actions/members.actions'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Role } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { UNNAMED } from '@/hooks/useMemberProfiles'
import { BoxIcon, ChevronRightIcon, EllipsisIcon, XIcon } from '@/lib/icons'
import type { AuthorProfile } from '@/lib/chat/message-author'
import { Badge } from '@rerun/ui/primitives'
import { CardAvatar } from '@rerun/ui/chat'
import { useTranslations } from 'next-intl'
import { useState, type ComponentProps } from 'react'

const asIs = (path: string) => path

type MemberRowProps = {
    member: WorkspaceMember
    profile: AuthorProfile | null
    isSelf: boolean
    // The member's role, and the ones the viewer may give them (`givable`), all listed.
    role: Role | null
    roles: Role[]
    givable: (role: Role) => string | undefined
    viewerIsAdmin: boolean
    // Why the viewer may not change this member, undefined when they may.
    manageReason: string | undefined
    isLastAdmin: boolean
    busy: boolean
    onRoleChange: (roleId: string) => void
    onRemove: () => void
    // Opens the Boxes of this person. Absent where the viewer may not read them.
    onOpen?: () => void
}

export function WorkspaceMemberRow({ member, profile, isSelf, role, roles, givable, viewerIsAdmin, manageReason, isLastAdmin, busy, onRoleChange, onRemove, onOpen }: MemberRowProps) {
    const t = useTranslations('dialogs.members')
    const tManaged = useTranslations('managed')
    const roleCopy = useRoleCopy()
    const [confirmingRemoval, setConfirmingRemoval] = useState(false)
    const email = member.email ?? t('unknownUser')
    const name = profile?.name && profile.name !== UNNAMED ? profile.name : null
    const tErrors = useTranslations('errors')
    // Only an Admin gives or takes the Admin role, and taking an Admin out takes it too.
    const adminOnly = role?.kind === 'admin' && !viewerIsAdmin ? tErrors('adminOnlyAdminRole') : undefined
    const roleChangeBlocked = isSelf ? t('ownRole') : isLastAdmin ? t('lastAdmin') : adminOnly
    // The organization that runs the workspace lets its people go, from its console.
    const manager = useWorkspaceManager()
    const removalBlocked = manager ? tManaged('removeAsk', { manager: manager.name }) : adminOnly

    return (
        <>
            <PanelRow
                onClick={onOpen}
                leading={<CardAvatar src={profile?.photo} fileUrl={asIs} name={name ?? email} className="size-8" />}
                title={
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{name ?? email}</span>
                        {isSelf && <span className="shrink-0 text-xs font-normal text-muted-foreground">{t('you')}</span>}
                    </span>
                }
                description={name ? email : undefined}
                actions={
                    <>
                        <span className="me-1 flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground @max-md:hidden">
                            <BoxIcon className="size-3.5 shrink-0" />
                            {role?.kind === 'admin' || member.boxScope === 'all' ? t('scope.all.label') : t('namedBoxes')}
                        </span>
                        {/* The menu is portaled, and React still bubbles its clicks to the row. */}
                        <div className="flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                            <DropdownMenu>
                                <TooltipDisabledReason reason={manageReason}>
                                    <DropdownMenuTrigger asChild>
                                        <Button type="button" variant="ghost" size="icon-xs" disabled={!!manageReason || busy} aria-label={t('manage', { email })} className="text-muted-foreground">
                                            <EllipsisIcon className="size-4" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                </TooltipDisabledReason>
                                <DropdownMenuContent align="end" className="min-w-40">
                                    <TooltipDisabledReason reason={roleChangeBlocked} side="bottom" className="flex w-full">
                                        <DropdownMenuSub>
                                            <DropdownMenuSubTrigger disabled={!!roleChangeBlocked} className="w-full">
                                                {t('role')}
                                            </DropdownMenuSubTrigger>
                                            <DropdownMenuSubContent className="min-w-40">
                                                <DropdownMenuRadioGroup value={role?.id ?? ''} onValueChange={onRoleChange}>
                                                    {roles.map(option => (
                                                        <TooltipDisabledReason key={option.id} reason={givable(option)} side="left" className="flex w-full">
                                                            <DropdownMenuRadioItem value={option.id} disabled={!!givable(option)} className="w-full">
                                                                {roleCopy.name(option)}
                                                            </DropdownMenuRadioItem>
                                                        </TooltipDisabledReason>
                                                    ))}
                                                </DropdownMenuRadioGroup>
                                            </DropdownMenuSubContent>
                                        </DropdownMenuSub>
                                    </TooltipDisabledReason>
                                    {!isSelf && (
                                        <>
                                            <DropdownMenuSeparator />
                                            <TooltipDisabledReason reason={removalBlocked} side="bottom" className="flex w-full">
                                                <DropdownMenuItem variant="destructive" disabled={!!removalBlocked} onSelect={() => setConfirmingRemoval(true)} className="w-full">
                                                    {t('remove')}
                                                </DropdownMenuItem>
                                            </TooltipDisabledReason>
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                        {onOpen && <ChevronRightIcon className="size-4 text-muted-foreground" />}
                    </>
                }
            />
            <ConfirmDialog
                open={confirmingRemoval}
                onOpenChange={setConfirmingRemoval}
                title={t('removeConfirm.title', { email })}
                description={t('removeConfirm.description')}
                confirmLabel={t('remove')}
                onConfirm={onRemove}
            />
        </>
    )
}

export function WorkspaceInviteRowView({ invite, revokeReason, onRevoke }: { invite: WorkspaceInviteRow; revokeReason: string | undefined; onRevoke: () => void }) {
    const t = useTranslations('dialogs.members')
    return (
        <PanelRow
            leading={<CardAvatar name={invite.email} className="size-8 opacity-60" />}
            title={<span className="text-muted-foreground">{invite.email}</span>}
            description={invite.boxScope === 'assigned' ? t('invite.assignLater') : undefined}
            meta={
                <Badge size="xs" tone="neutral" glow={false}>
                    {t('invite.pending')}
                </Badge>
            }
            actions={
                !revokeReason ? (
                    <ConfirmDialog title={t('revokeConfirm.title', { email: invite.email })} description={t('revokeConfirm.description')} confirmLabel={t('revokeConfirm.confirm')} onConfirm={onRevoke}>
                        <RevokeButton />
                    </ConfirmDialog>
                ) : (
                    <TooltipDisabledReason reason={revokeReason}>
                        <RevokeButton disabled />
                    </TooltipDisabledReason>
                )
            }
        />
    )
}

// The trigger of the confirmation hands its click and its ref to this button: dropping them leaves
// the cross dead.
function RevokeButton(props: ComponentProps<typeof Button>) {
    const t = useTranslations('dialogs.members')
    return (
        <Button type="button" variant="ghost" size="icon-xs" aria-label={t('invite.revoke')} className="text-muted-foreground" {...props}>
            <XIcon className="size-4" />
        </Button>
    )
}
