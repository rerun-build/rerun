'use client'

import { asIs } from '@/components/dialogs/access-person'
import { GROUP_ICONS, PERMISSION_GROUPS, isLockedRole, type Role, type RoleMember } from '@/components/settings/roles/permission-catalog'
import { LevelCell, MatrixSkeleton, checkReadOnlyReason, PermissionCheck, PermissionLabel, RolesMatrix, type RolesMatrixProps } from '@/components/settings/roles/RolesMatrix'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { RoleKindBadge } from '@/components/settings/roles/RoleKindBadge'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ChevronRightIcon, LockIcon, PlusIcon, UserCogIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { CardAvatar } from '@rerun/ui/chat'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

export type WorkspaceRolesViewProps = RolesMatrixProps & { onCreate: () => void }

// The Roles page of Settings: a line per role that says what it gives and who holds it, then every role
// side by side in the matrix. On a phone, the lines open one role at a time.
export function WorkspaceRolesView({ onCreate, ...matrix }: WorkspaceRolesViewProps) {
    const t = useTranslations('dialogs.roles')
    const phone = useIsMobile()
    const [openedId, setOpenedId] = useState<string | null>(null)
    const opened = phone ? (matrix.roles.find(role => role.id === openedId) ?? null) : null
    const copy = useRoleCopy()

    useSettingsSubPage(
        opened
            ? { key: `roles:${opened.id}`, icon: UserCogIcon, title: copy.name(opened), description: copy.summary(opened), onBack: () => setOpenedId(null), backLabel: t('title') }
            : {
                  key: 'roles',
                  description: t('description'),
                  actions: (
                      <TooltipDisabledReason reason={matrix.readOnlyReason}>
                          <Button size="sm" onClick={onCreate} disabled={!!matrix.readOnlyReason}>
                              <PlusIcon />
                              <span className="max-sm:sr-only">{t('newRole')}</span>
                          </Button>
                      </TooltipDisabledReason>
                  ),
              },
    )

    const loading = matrix.roles.length === 0
    if (opened) return <RoleDetail {...matrix} role={opened} />
    return (
        <div className="@container flex flex-col gap-8 px-4 pt-2 pb-8">
            <RoleSummary roles={matrix.roles} members={matrix.members} loading={loading} onOpen={phone ? setOpenedId : undefined} />
            {!phone && (
                <PanelSection label={t('matrixTitle')} description={t('matrixDescription')}>
                    <div className="-mx-4 flex flex-col">{loading ? <MatrixSkeleton /> : <RolesMatrix {...matrix} />}</div>
                </PanelSection>
            )}
        </div>
    )
}

// The roles first, each on a line that reads alone: what it lets its people do, and who they are. On a
// phone a line opens the role, where the matrix has no room.
function RoleSummary({ roles, members, loading, onOpen }: { roles: Role[]; members: RoleMember[]; loading: boolean; onOpen?: (roleId: string) => void }) {
    const t = useTranslations('dialogs.roles')
    const copy = useRoleCopy()
    return (
        <PanelSection label={loading ? t('title') : t('listTitle', { count: roles.length })} description={t('listDescription')}>
            {loading ? (
                <SkeletonPanelRows rows={5} />
            ) : (
                <PanelList>
                    {roles.map(role => (
                        <PanelRow
                            key={role.id}
                            icon={isLockedRole(role) ? LockIcon : UserCogIcon}
                            onClick={onOpen ? () => onOpen(role.id) : undefined}
                            title={
                                <span className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate">{copy.name(role)}</span>
                                    <RoleKindBadge role={role} />
                                </span>
                            }
                            description={copy.summary(role)}
                            actions={
                                <>
                                    <Holders members={members.filter(member => member.roleId === role.id)} />
                                    {onOpen && <ChevronRightIcon className="size-4 text-muted-foreground" />}
                                </>
                            }
                        />
                    ))}
                </PanelList>
            )}
        </PanelSection>
    )
}

function Holders({ members }: { members: RoleMember[] }) {
    const t = useTranslations('dialogs.roles')
    if (members.length === 0) return <span className="text-xs whitespace-nowrap text-muted-foreground">{t('memberCount', { count: 0 })}</span>
    return (
        <span className="flex items-center gap-2" aria-label={t('memberCount', { count: members.length })}>
            <span className="flex gap-1">
                {members.slice(0, 3).map(member => (
                    <CardAvatar key={member.id} src={member.photo} fileUrl={asIs} name={member.name} className="size-6" />
                ))}
            </span>
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums @max-md:hidden">{t('memberCount', { count: members.length })}</span>
        </span>
    )
}

// One role on a phone: a line per group with its level, its permissions under it.
function RoleDetail({ role, readOnlyReason, closedReason, onPermissionsChange }: RolesMatrixProps & { role: Role }) {
    const groups = useTranslations('dialogs.roles.groups')
    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
            {PERMISSION_GROUPS.map(group => {
                const Icon = GROUP_ICONS[group.id]
                return (
                    <section key={group.id} className="border-b py-3 last:border-b-0">
                        <div className="flex items-center justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-foreground">
                                <Icon className="size-4 shrink-0 text-muted-foreground" />
                                {groups(group.id)}
                            </span>
                            <span className="w-24 shrink-0">
                                <LevelCell group={group} role={role} readOnlyReason={readOnlyReason} closedReason={closedReason} onChange={permissions => onPermissionsChange(role.id, permissions)} />
                            </span>
                        </div>
                        <ul className="mt-1.5 flex flex-col">
                            {group.permissions.map(permission => {
                                const closed = closedReason?.(permission.key)
                                return (
                                    <li key={permission.key} className="flex min-h-9 items-center justify-between gap-3 ps-[1.6rem] text-xs text-muted-foreground">
                                        <span className={cn(closed && 'opacity-50')}>
                                            <PermissionLabel permissionKey={permission.key} />
                                        </span>
                                        <PermissionCheck permissionKey={permission.key} role={role} readOnlyReason={checkReadOnlyReason(role, permission.key, closed, readOnlyReason)} onPermissionsChange={onPermissionsChange} />
                                    </li>
                                )
                            })}
                        </ul>
                    </section>
                )
            })}
        </div>
    )
}
