'use client'

import { track } from '@rerun/analytics/client'
import type { OrganizationRoleTemplate } from '@rerun/contracts'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { Badge, PANEL_ROW_HOVER, PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { RoleNameDialog } from '@/components/settings/roles/RoleNameDialog'
import { Button } from '@/components/ui/button'
import { consoleRolePath } from '@/ee/lib/organizations/console-routes'
import type { ConsoleRoles } from '@/ee/services/organization-people.service'
import { ChevronRightIcon, PlusIcon, ShieldCheckIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { Section } from '../parts'
import type { WriteBlock } from '../types'
import { BUILT_IN_ROLES, holdersOf, ROLE_STARTS, roleColor, type NewRole, type RoleStart } from './roles'
import { RoleFaces } from './RoleFaces'
import { RoleStarts } from './RoleStarts'
import { useRoleSummary } from './useRoleSummary'

const FACES_SHOWN = 4

type RolesViewProps = { data: ConsoleRoles; block: WriteBlock | null; onCreate: (role: NewRole) => void }

// The roles of the agency, then the ones every workspace comes with. Each opens on its own page.
export function RolesView({ data, block, onCreate }: RolesViewProps) {
    const t = useTranslations('organization.consoleRoles')
    const held = useHeldBy(block)
    const [starting, setStarting] = useState<RoleStart | null>(null)
    const { roles, people } = data
    return (
        <ConsolePage
            title={t('title')}
            lead={t('lead')}
            aside={
                roles.length > 0 && (
                    <Button onClick={held.guard(() => setStarting('blank'))} className="max-sm:w-full">
                        <PlusIcon />
                        {t('new')}
                    </Button>
                )
            }
        >
            <Section title={t('own.title')} description={t('own.line')}>
                {roles.length === 0 ? (
                    <RoleStarts held={held} onStart={setStarting} />
                ) : (
                    <AnimatedList appearOnMount={false} className="flex flex-col gap-3">
                        {roles.map((role, index) => (
                            <AnimatedListItem key={role.id}>
                                <OwnRoleRow role={role} color={roleColor(index)} people={people} />
                            </AnimatedListItem>
                        ))}
                    </AnimatedList>
                )}
            </Section>
            <BuiltInRoles people={people} />
            <RoleNameDialog
                mode="create"
                initialName={starting && starting !== 'blank' ? t(`starts.${starting}.name`) : ''}
                open={starting !== null}
                onOpenChange={open => !open && setStarting(null)}
                onSubmit={name => starting && onCreate({ name, permissions: ROLE_STARTS[starting], from: starting })}
            />
        </ConsolePage>
    )
}

type People = ConsoleRoles['people']

// The whole row leads to the page of the role.
function RoleLink({ role, name, kind }: { role: string; name: string; kind: 'organization' | 'built_in' }) {
    return (
        <Link href={consoleRolePath(role)} onClick={() => track('org_role_opened', { kind })} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
            {name}
        </Link>
    )
}

const CHEVRON = <ChevronRightIcon className="size-4 text-muted-foreground rtl:rotate-180" />
const LINKED = cn('relative', PANEL_ROW_HOVER)

function OwnRoleRow({ role, color, people }: { role: OrganizationRoleTemplate; color: string; people: People }) {
    const t = useTranslations('organization.consoleRoles')
    const summary = useRoleSummary()
    const holders = holdersOf(people, role.id)
    return (
        <PanelRow
            className={LINKED}
            leading={
                <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg" style={{ background: `color-mix(in oklab, ${color} 16%, var(--background))` }}>
                    <span className="size-2.5 rounded-full" style={{ background: color }} />
                </span>
            }
            title={<RoleLink role={role.id} name={role.name} kind="organization" />}
            description={summary(role.permissions)}
            meta={
                <>
                    <RoleFaces people={holders} max={FACES_SHOWN} className="max-sm:hidden" />
                    <span className="text-xs text-muted-foreground tabular-nums">{t('holders', { count: holders.length })}</span>
                </>
            }
            actions={CHEVRON}
        />
    )
}

function BuiltInRoles({ people }: { people: People }) {
    const t = useTranslations('organization.consoleRoles')
    const tDefaults = useTranslations('dialogs.roles.defaults')
    return (
        <Section title={t('builtIn.title')} description={t('builtIn.line')}>
            <PanelList>
                {BUILT_IN_ROLES.map(role => (
                    <PanelRow
                        key={role}
                        className={LINKED}
                        icon={ShieldCheckIcon}
                        title={<RoleLink role={role} name={tDefaults(`${role}.name`)} kind="built_in" />}
                        description={tDefaults(`${role}.summary`)}
                        meta={
                            <>
                                <span className="text-xs text-muted-foreground tabular-nums">{t('holders', { count: holdersOf(people, role).length })}</span>
                                <Badge size="xs" tone="neutral" glow={false} className="max-sm:hidden">
                                    {t('builtIn.badge')}
                                </Badge>
                            </>
                        }
                        actions={CHEVRON}
                    />
                ))}
            </PanelList>
        </Section>
    )
}
