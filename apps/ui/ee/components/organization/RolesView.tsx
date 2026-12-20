'use client'

import { permissionOpen, type OrganizationRoleTemplate, type OrganizationRoleReach, type WorkspaceFeatures } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import type { PermissionKey, Role, RoleMember } from '@/components/settings/roles/permission-catalog'
import { RoleNameDialog } from '@/components/settings/roles/RoleNameDialog'
import { MatrixSkeleton, RolesMatrix } from '@/components/settings/roles/RolesMatrix'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { PlusIcon, UserCogIcon, UsersIcon } from '@/lib/icons'

import { Heading, Page } from './parts'
import { TemplateReachEditor } from './TemplateReach'
import type { ConsoleWorkspace, TemplateReach, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'

type ReachWorkspace = Pick<ConsoleWorkspace, 'id' | 'name' | 'iconUrl'>

export type RoleChange = { name: string; permissions: PermissionKey[]; reach: OrganizationRoleReach }

type RolesViewProps = {
    roles: OrganizationRoleTemplate[]
    workspaces: ReachWorkspace[]
    // The organization's defaults: a permission whose feature they turn off shows greyed.
    features: WorkspaceFeatures
    block: WriteBlock | null
    onCreate: (role: RoleChange) => void
    onChange: (role: OrganizationRoleTemplate, change: RoleChange) => void
    onDelete: (role: OrganizationRoleTemplate) => void
}

type Naming = { mode: 'create' } | { mode: 'rename'; role: OrganizationRoleTemplate } | { mode: 'duplicate'; role: OrganizationRoleTemplate }

// The matrix reads a role of the organization as one the workspace wrote: named, editable, deletable.
const matrixRole = (role: OrganizationRoleTemplate): Role => ({ id: role.id, kind: 'custom', name: role.name, permissions: role.permissions })

// The matrix counts people by role: one placeholder for each person holding it somewhere.
const holders = (roles: OrganizationRoleTemplate[]): RoleMember[] => roles.flatMap(role => Array.from({ length: role.memberCount }, (_, index) => ({ id: `${role.id}:${index}`, name: '', email: '', roleId: role.id })))

const changeOf = (role: OrganizationRoleTemplate, patch: Partial<RoleChange> = {}): RoleChange => ({ name: role.name, permissions: role.permissions, reach: role.reach, ...patch })

// The organization's own roles, written once and pushed into the workspaces each one reaches, where
// their admins give them but never change them.
export function RolesView({ roles, workspaces, features, block, onCreate, onChange, onDelete }: RolesViewProps) {
    const t = useTranslations('organization.consoleRoles')
    const reason = useBlockReason(block)
    const [naming, setNaming] = useState<Naming | null>(null)
    const [reaching, setReaching] = useState<OrganizationRoleTemplate | null>(null)
    const [deleting, setDeleting] = useState<OrganizationRoleTemplate | null>(null)
    const byId = (id: string) => roles.find(role => role.id === id)
    const startNaming = (mode: 'rename' | 'duplicate') => (shown: Role) => {
        const role = byId(shown.id)
        if (role) setNaming({ mode, role })
    }

    const newButton = (
        <TooltipDisabledReason reason={reason}>
            <Button disabled={!!reason} onClick={() => setNaming({ mode: 'create' })}>
                <PlusIcon />
                {t('new')}
            </Button>
        </TooltipDisabledReason>
    )

    const name = (value: string) => {
        if (!naming) return
        if (naming.mode === 'rename') return onChange(naming.role, changeOf(naming.role, { name: value }))
        onCreate(naming.mode === 'duplicate' ? changeOf(naming.role, { name: value }) : { name: value, permissions: [], reach: { kind: 'all' } })
    }

    return (
        <Page>
            <div className="space-y-8">
                <Heading title={t('title')} meta={roles.length > 0 ? roles.length : undefined} actions={roles.length > 0 && newButton} />
                {roles.length === 0 ? (
                    <EmptyState icon={UserCogIcon} title={t('empty.title')} description={t('empty.description')} action={newButton} className="py-20" />
                ) : (
                    <div className="flex overflow-hidden rounded-2xl bg-popover ring-1 ring-border [--background:var(--popover)]">
                        <RolesMatrix
                            roles={roles.map(matrixRole)}
                            members={holders(roles)}
                            readOnlyReason={reason}
                            closedReason={key => (permissionOpen(features, key) ? undefined : t('closed'))}
                            onPermissionsChange={(id, permissions) => {
                                const role = byId(id)
                                if (role) onChange(role, changeOf(role, { permissions }))
                            }}
                            onRename={startNaming('rename')}
                            onDuplicate={startNaming('duplicate')}
                            onReset={() => {}}
                            onDelete={role => setDeleting(byId(role.id) ?? null)}
                            menuItems={role => (
                                <DropdownMenuItem disabled={!!reason} onSelect={() => setReaching(byId(role.id) ?? null)}>
                                    {t('reach.menu')}
                                </DropdownMenuItem>
                            )}
                        />
                    </div>
                )}
            </div>
            <RoleNameDialog
                mode={naming?.mode === 'rename' ? 'rename' : 'create'}
                initialName={naming?.mode === 'rename' ? naming.role.name : naming?.mode === 'duplicate' ? t('copyName', { name: naming.role.name }) : ''}
                open={!!naming}
                onOpenChange={open => !open && setNaming(null)}
                onSubmit={name}
            />
            <RoleReachDialog role={reaching} workspaces={workspaces} onOpenChange={open => !open && setReaching(null)} onSave={reach => reaching && onChange(reaching, changeOf(reaching, { reach }))} />
            <ConfirmDialog
                open={!!deleting}
                onOpenChange={open => !open && setDeleting(null)}
                title={t('deleteConfirm.title', { name: deleting?.name ?? '' })}
                description={t('deleteConfirm.description')}
                confirmLabel={t('deleteConfirm.confirm')}
                onConfirm={() => deleting && onDelete(deleting)}
            />
        </Page>
    )
}

function RoleReachDialog({ role, workspaces, onOpenChange, onSave }: { role: OrganizationRoleTemplate | null; workspaces: ReachWorkspace[]; onOpenChange: (open: boolean) => void; onSave: (reach: OrganizationRoleReach) => void }) {
    return (
        <Dialog open={!!role} onOpenChange={onOpenChange}>
            {/* Focus would land on the first card, which then reads as picked. */}
            <DialogContent className="sm:max-w-md" onOpenAutoFocus={event => event.preventDefault()}>
                {role && <ReachForm key={role.id} role={role} workspaces={workspaces} onClose={() => onOpenChange(false)} onSave={onSave} />}
            </DialogContent>
        </Dialog>
    )
}

// A role reaches every workspace or a list of them: the editor of templates, without its `internal`.
const roleReachOf = (reach: TemplateReach): OrganizationRoleReach => (reach.kind === 'chosen' ? reach : { kind: 'all' })

function ReachForm({ role, workspaces, onClose, onSave }: { role: OrganizationRoleTemplate; workspaces: ReachWorkspace[]; onClose: () => void; onSave: (reach: OrganizationRoleReach) => void }) {
    const t = useTranslations('organization.consoleRoles.reach')
    const tCommon = useTranslations('common')
    const [reach, setReach] = useState<OrganizationRoleReach>(role.reach)
    const empty = reach.kind === 'chosen' && reach.workspaceIds.length === 0
    return (
        <>
            <DialogHeaderBar icon={UsersIcon} title={t('title', { name: role.name })} />
            <TemplateReachEditor
                value={reach}
                onChange={next => setReach(roleReachOf(next))}
                workspaces={workspaces}
                label={t('label')}
                options={[
                    { value: 'all', label: t('all.label'), summary: t('all.summary') },
                    { value: 'chosen', label: t('chosen.label'), summary: t('chosen.summary') },
                ]}
            />
            <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button
                    disabled={empty}
                    onClick={() => {
                        onSave(reach)
                        onClose()
                    }}
                >
                    {tCommon('save')}
                </Button>
            </DialogFooter>
        </>
    )
}

export function RolesSkeleton() {
    const t = useTranslations('organization.consoleRoles')
    return (
        <Page>
            <div className="space-y-8">
                <Heading title={t('title')} />
                <div className="flex overflow-hidden rounded-2xl bg-popover ring-1 ring-border [--background:var(--popover)]">
                    <MatrixSkeleton />
                </div>
            </div>
        </Page>
    )
}
