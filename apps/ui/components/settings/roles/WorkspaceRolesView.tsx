'use client'

import { GROUP_ICONS, PERMISSION_GROUPS, type Role } from '@/components/settings/roles/permission-catalog'
import { LevelCell, MatrixSkeleton, checkReadOnlyReason, PermissionCheck, PermissionLabel, RolesMatrix, type RolesMatrixProps } from '@/components/settings/roles/RolesMatrix'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { RoleKindBadge } from '@/components/settings/roles/RoleKindBadge'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { Button } from '@/components/ui/button'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ChevronRightIcon, PlusIcon, UserCogIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

export type WorkspaceRolesViewProps = RolesMatrixProps & { onCreate: () => void }

// The Roles page of the Settings dialog: every role side by side, what each one may do. On a phone,
// the roles as a list, and one role at a time.
export function WorkspaceRolesView({ onCreate, ...matrix }: WorkspaceRolesViewProps) {
    const t = useTranslations('dialogs.roles')
    const phone = useIsMobile()
    const [openedId, setOpenedId] = useState<string | null>(null)
    const opened = phone ? (matrix.roles.find(role => role.id === openedId) ?? null) : null
    const copy = useRoleCopy()

    useSettingsSubPage(
        opened
            ? { key: `roles:${opened.id}`, icon: UserCogIcon, title: copy.name(opened), onBack: () => setOpenedId(null), backLabel: t('title') }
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
    if (!phone) return loading ? <MatrixSkeleton /> : <RolesMatrix {...matrix} />
    if (opened) return <RoleDetail {...matrix} role={opened} />
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4">
            {loading && <SkeletonPanelRows rows={5} />}
            {matrix.roles.map(role => (
                <PanelRow
                    key={role.id}
                    onClick={() => setOpenedId(role.id)}
                    title={
                        <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate">{copy.name(role)}</span>
                            <RoleKindBadge role={role} />
                        </span>
                    }
                    description={t('memberCount', { count: matrix.members.filter(member => member.roleId === role.id).length })}
                    actions={<ChevronRightIcon className="size-4 text-muted-foreground" />}
                />
            ))}
        </div>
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
