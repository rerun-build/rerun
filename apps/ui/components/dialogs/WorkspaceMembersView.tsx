'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { isWhiteLabel } from '@rerun/contracts'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import type { WorkspaceInviteRow, WorkspaceMember } from '@/app/api/_actions/members.actions'
import type { MemberAccessView, MemberBoxAccess } from '@/app/api/_actions/space-access.actions'
import type { BoxAccess } from '@/app/api/_auth/access'
import type { BoxScope } from '@/app/api/_auth/box-scope'
import { MemberBoxesView } from '@/components/dialogs/MemberBoxesView'
import { asIs, personLabel, useBoxAccessCopy } from '@/components/dialogs/access-person'
import { WorkspaceInviteBand } from '@/components/dialogs/WorkspaceInviteBand'
import { WorkspaceInviteRowView, WorkspaceMemberRow } from '@/components/dialogs/WorkspaceMemberRow'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelSteps } from '@/components/ui/panel-steps'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import type { AuthorProfile } from '@/lib/chat/message-author'
import type { Role } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useGivableRole } from '@/components/settings/roles/useGivableRole'
import { useCan, useRoleCan } from '@/hooks/useCan'
import { CardAvatar } from '@rerun/ui/chat'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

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
    const canSetScope = useCan('members.manage')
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
                        canSetScope={canSetScope}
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

function roleOfMember(member: WorkspaceMember, roles: Role[]): Role | null {
    return roles.find(role => role.id === member.roleId) ?? null
}

type RoleGroup = { role: Role | null; members: WorkspaceMember[]; invites: WorkspaceInviteRow[] }

// The team in the order of the roles, the people of a role and their pending invitations together; anyone
// whose role is gone comes last.
function groupByRole(members: WorkspaceMember[], invites: WorkspaceInviteRow[], roles: Role[]): RoleGroup[] {
    const known = new Set(roles.map(role => role.id))
    const groups: RoleGroup[] = roles.map(role => ({ role, members: members.filter(member => member.roleId === role.id), invites: invites.filter(invite => invite.roleId === role.id) }))
    groups.push({ role: null, members: members.filter(member => !member.roleId || !known.has(member.roleId)), invites: invites.filter(invite => !invite.roleId || !known.has(invite.roleId)) })
    return groups.filter(group => group.members.length + group.invites.length > 0)
}

function MembersList({ loading, members, invites, currentUserId, roles, maxSeats, inviteLink, busy, profileOf, onInvite, onRoleChange, onRemove, onRevoke, onOpenMember }: WorkspaceMembersViewProps) {
    const t = useTranslations('dialogs.members')
    const roleCopy = useRoleCopy()
    const canRevoke = useRoleCan('members.invite')
    const canManage = useCan('members.manage')
    const canSetAccess = useCan('boxes.access')
    const { viewerIsAdmin, givable } = useGivableRole(roles)
    const inviteMembers = useWorkspaceFeature('inviteMembers')
    const adminCount = members.filter(m => roleOfMember(m, roles)?.kind === 'admin').length

    return (
        <div className="@container flex flex-col gap-8 px-4 pt-2 pb-8">
            {inviteMembers && <WorkspaceInviteBand loading={loading} members={members} invites={invites} roles={roles} maxSeats={maxSeats} inviteLink={inviteLink} profileOf={profileOf} onInvite={onInvite} />}
            {loading ? (
                <SkeletonPanelRows rows={4} />
            ) : (
                groupByRole(members, invites, roles).map(group => (
                    <PanelSection
                        key={group.role?.id ?? 'none'}
                        label={group.role ? roleCopy.name(group.role) : t('noRole')}
                        description={group.role ? roleCopy.summary(group.role) : undefined}
                        aside={<span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{t('sectionCount', { count: group.members.length + group.invites.length })}</span>}
                    >
                        <AnimatedSize>
                            <PanelList>
                                {group.members.map(member => (
                                    <WorkspaceMemberRow
                                        key={member.userId}
                                        member={member}
                                        profile={profileOf(member.userId)}
                                        isSelf={member.userId === currentUserId}
                                        role={group.role}
                                        roles={roles}
                                        givable={givable}
                                        viewerIsAdmin={viewerIsAdmin}
                                        manageReason={canManage ? undefined : t('adminOnly')}
                                        isLastAdmin={group.role?.kind === 'admin' && adminCount <= 1}
                                        busy={busy}
                                        onRoleChange={next => onRoleChange(member, next)}
                                        onRemove={() => onRemove(member)}
                                        onOpen={canSetAccess || member.userId === currentUserId ? () => onOpenMember(member) : undefined}
                                    />
                                ))}
                                {group.invites.map(inv => (
                                    <WorkspaceInviteRowView key={inv.id} invite={inv} revokeReason={canRevoke ? undefined : t('adminOnly')} onRevoke={() => onRevoke(inv)} />
                                ))}
                            </PanelList>
                        </AnimatedSize>
                    </PanelSection>
                ))
            )}
        </div>
    )
}
