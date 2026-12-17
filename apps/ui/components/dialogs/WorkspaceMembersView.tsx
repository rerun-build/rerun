'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { exampleEmailDomain, isWhiteLabel } from '@rerun/contracts'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import type { WorkspaceInviteRow, WorkspaceMember } from '@/app/api/_actions/members.actions'
import type { MemberAccessView, MemberBoxAccess } from '@/app/api/_actions/space-access.actions'
import type { BoxAccess } from '@/app/api/_auth/access'
import type { BoxScope } from '@/app/api/_auth/box-scope'
import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { CopyLine } from '@/components/dialogs/CopyLine'
import { MemberBoxesView } from '@/components/dialogs/MemberBoxesView'
import { asIs, personLabel, useBoxAccessCopy } from '@/components/dialogs/access-person'
import { WorkspaceInviteRowView, WorkspaceMemberRow } from '@/components/dialogs/WorkspaceMemberRow'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelList, PanelScroller } from '@/components/ui/panel-list'
import { PanelSteps } from '@/components/ui/panel-steps'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SkeletonList } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import type { AuthorProfile } from '@/lib/chat/message-author'
import { Loader2Icon } from '@/lib/icons'
import type { Role } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useCan } from '@/hooks/useCan'
import { useSession } from '@/supabase/session/SessionProvider'
import { CardAvatar } from '@rerun/ui/chat'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The person whose Boxes are open in the drill-in, and those Boxes once read.
export type OpenedMember = { member: WorkspaceMember; access: MemberAccessView | null }

export type WorkspaceMembersViewProps = {
    loading: boolean
    members: WorkspaceMember[]
    invites: WorkspaceInviteRow[]
    currentUserId: string | null
    // Every role of the workspace, for the picker of a member and of an invitation.
    roles: Role[]
    // Null when the workspace has no cap, the case of every trial and paid plan.
    maxSeats: number | null
    inviteLink: { email: string; url: string } | null
    busy: boolean
    profileOf: (userId: string) => AuthorProfile | null
    // Resolves true once the invitation is out, so the field can be cleared.
    onInvite: (email: string, boxScope: BoxScope, roleId: string | undefined) => Promise<boolean>
    onRoleChange: (member: WorkspaceMember, roleId: string) => void
    onRemove: (member: WorkspaceMember) => void
    onRevoke: (invite: WorkspaceInviteRow) => void
    opened: OpenedMember | null
    onOpenMember: (member: WorkspaceMember) => void
    onCloseMember: () => void
    onScopeChange: (member: WorkspaceMember, scope: BoxScope) => void
    onBoxLevelChange: (member: WorkspaceMember, box: MemberBoxAccess, level: BoxAccess) => void
    onRestrictBox: (member: WorkspaceMember, box: MemberBoxAccess) => void
}

export function WorkspaceMembersView(props: WorkspaceMembersViewProps) {
    const t = useTranslations('dialogs.members')
    const managed = isWhiteLabel(useBrand())
    const copy = useBoxAccessCopy()
    const { opened, busy, profileOf, onCloseMember, onScopeChange, onBoxLevelChange, onRestrictBox } = props
    const canSetAccess = useCan('boxes.access')
    const openedProfile = opened ? profileOf(opened.member.userId) : null
    const openedName = opened ? personLabel(openedProfile, opened.member.email, copy.teammate).title : ''
    useSettingsSubPage(
        opened
            ? {
                  key: opened.member.userId,
                  icon: <CardAvatar src={openedProfile?.photo} fileUrl={asIs} name={openedName} className="size-10" />,
                  title: t('boxes.title', { person: openedName }),
                  description: opened.member.email ?? undefined,
                  onBack: onCloseMember,
                  backLabel: t('title'),
              }
            : { key: 'list', description: managed ? t('descriptionManaged') : t('description') }
    )

    return (
        <>
            <PanelSteps stepKey={opened ? opened.member.userId : 'list'} depth={opened ? 1 : 0}>
                {opened ? (
                    <MemberBoxesView
                        member={opened.member}
                        profile={profileOf(opened.member.userId)}
                        access={opened.access}
                        viewerIsAdmin={canSetAccess}
                        busy={busy}
                        onScopeChange={scope => onScopeChange(opened.member, scope)}
                        onLevelChange={(box, level) => onBoxLevelChange(opened.member, box, level)}
                        onRestrict={box => onRestrictBox(opened.member, box)}
                    />
                ) : (
                    <MembersList {...props} />
                )}
            </PanelSteps>
        </>
    )
}

// The role a member holds, read from the legacy column while their row names none.
function roleOfMember(member: WorkspaceMember, roles: Role[]): Role | null {
    return roles.find(role => role.id === member.roleId) ?? roles.find(role => (member.role === 'admin' ? role.kind === 'admin' : role.defaultKey === 'member')) ?? null
}

function MembersList({ loading, members, invites, currentUserId, roles, maxSeats, inviteLink, busy, profileOf, onInvite, onRoleChange, onRemove, onRevoke, onOpenMember }: WorkspaceMembersViewProps) {
    const t = useTranslations('dialogs.members')
    const roleCopy = useRoleCopy()
    const { permissions } = useSession()
    const canInvite = useCan('members.invite')
    const canManage = useCan('members.manage')
    const canSetAccess = useCan('boxes.access')
    const [roleId, setRoleId] = useState<string | undefined>(undefined)
    const viewer = members.find(member => member.userId === currentUserId)
    const viewerIsAdmin = !!viewer && roleOfMember(viewer, roles)?.kind === 'admin'
    // Only an Admin gives Admin, and nobody gives a role wider than their own.
    const givable = (role: Role): string | undefined => {
        if (viewerIsAdmin) return undefined
        if (role.kind === 'admin') return t('adminGivesAdmin')
        return role.permissions.every(key => permissions?.has(key)) ? undefined : t('roleTooWide')
    }
    const inviteRoleId = roleId ?? roles.find(role => role.defaultKey === 'member')?.id
    const exampleDomain = exampleEmailDomain(useBrand())
    const [draft, setDraft] = useState('')
    const [boxScope, setBoxScope] = useState<BoxScope>('all')
    const [inviting, setInviting] = useState(false)
    const inviteMembers = useWorkspaceFeature('inviteMembers')

    const adminCount = members.filter(m => roleOfMember(m, roles)?.kind === 'admin').length
    const seatsFull = !loading && maxSeats != null && members.length + invites.length >= maxSeats
    const inviteDisabledReason = loading ? undefined : !canInvite ? t('adminOnly') : seatsFull ? (maxSeats === 1 ? t('seatsFullOne') : t('seatsFull', { count: maxSeats })) : undefined
    const email = draft.trim().toLowerCase()

    const invite = async () => {
        if (!EMAIL_RE.test(email) || inviting || inviteDisabledReason) return
        setInviting(true)
        const sent = await onInvite(email, boxScope, inviteRoleId)
        setInviting(false)
        if (sent) setDraft('')
    }

    return (
        <>
            {loading ? (
                <div className="p-4">
                    <SkeletonList rows={4} />
                </div>
            ) : (
                <PanelScroller className="p-4">
                    <PanelList>
                        {members.map(member => (
                            <WorkspaceMemberRow
                                key={member.userId}
                                member={member}
                                profile={profileOf(member.userId)}
                                isSelf={member.userId === currentUserId}
                                role={roleOfMember(member, roles)}
                                roles={roles}
                                givable={givable}
                                manageReason={canManage ? undefined : t('adminOnly')}
                                isLastAdmin={roleOfMember(member, roles)?.kind === 'admin' && adminCount <= 1}
                                busy={busy}
                                onRoleChange={next => onRoleChange(member, next)}
                                onRemove={() => onRemove(member)}
                                onOpen={canSetAccess || member.userId === currentUserId ? () => onOpenMember(member) : undefined}
                            />
                        ))}
                        {invites.map(inv => (
                            <WorkspaceInviteRowView key={inv.id} invite={inv} revokeReason={canInvite ? undefined : t('adminOnly')} onRevoke={() => onRevoke(inv)} />
                        ))}
                    </PanelList>
                </PanelScroller>
            )}

            {inviteMembers && (
                <div className="space-y-2 border-t p-4">
                    {inviteLink && (
                        <div className="space-y-1.5">
                            <p className="text-xs text-muted-foreground">{t('invite.linkHint', { email: inviteLink.email })}</p>
                            <CopyLine value={inviteLink.url} label={t('invite.copyLink')} />
                        </div>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="min-w-0 flex-1">
                            <Input
                                label={t('invite.emailLabel')}
                                type="email"
                                placeholder={t('invite.emailPlaceholder', { domain: exampleDomain })}
                                value={draft}
                                disabled={!loading && !canInvite}
                                onChange={e => setDraft(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault()
                                        invite()
                                    }
                                }}
                            />
                        </div>
                        <Field label={t('invite.boxes')} htmlFor="invite-box-scope" className="sm:w-44">
                            <Select value={boxScope} onValueChange={value => setBoxScope(value as BoxScope)} disabled={!loading && !canInvite}>
                                <SelectTrigger id="invite-box-scope" className="w-full">
                                    <SelectValue>{t(`scope.${boxScope}.label`)}</SelectValue>
                                </SelectTrigger>
                                <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                                    <SelectItem value="all">
                                        <OptionWithDescription label={t('scope.all.label')} description={t('scope.all.description')} />
                                    </SelectItem>
                                    <SelectItem value="assigned">
                                        <OptionWithDescription label={t('scope.assigned.label')} description={t('scope.assigned.description')} />
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </Field>
                        <Field label={t('invite.role')} htmlFor="invite-role" className="sm:w-36">
                            <Select value={inviteRoleId ?? ''} onValueChange={setRoleId} disabled={!loading && !canInvite}>
                                <SelectTrigger id="invite-role" className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent position="popper" align="end">
                                    {roles.map(role => (
                                        <SelectItem key={role.id} value={role.id} disabled={!!givable(role)}>
                                            {roleCopy.name(role)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                        <TooltipDisabledReason reason={inviteDisabledReason} className="max-sm:w-full">
                            <Button className="max-sm:w-full" onClick={invite} disabled={!!inviteDisabledReason || loading || !EMAIL_RE.test(email) || inviting}>
                                {inviting && <Loader2Icon className="animate-spin" />}
                                {t('invite.submit')}
                            </Button>
                        </TooltipDisabledReason>
                    </div>
                </div>
            )}
        </>
    )
}
