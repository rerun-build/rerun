'use client'

import { Badge, PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { consoleRolePath } from '@/ee/lib/organizations/console-routes'
import type { ConsoleRoles } from '@/ee/services/organization-people.service'
import { ChevronRightIcon, PlusIcon, ShieldCheckIcon } from '@/lib/icons'

import { ConsolePage } from '../page/ConsolePage'
import { Section } from '../parts'
import { RoleFaces } from './RoleFaces'
import { BUILT_IN_ROLES, holdersOf, roleColor } from './roles'
import { useRoleSummary } from './useRoleSummary'

// The roles as rows whose count, badge and arrow sit on one line, centred on the row.
export function RolesList({ data: { roles, people } }: { data: ConsoleRoles }) {
    const t = useTranslations('organization.consoleRoles')
    const tDefaults = useTranslations('dialogs.roles.defaults')
    const summary = useRoleSummary()
    return (
        <ConsolePage
            title={t('title')}
            lead={t('lead')}
            aside={
                <Button className="max-sm:w-full">
                    <PlusIcon />
                    {t('new')}
                </Button>
            }
        >
            <Section title={t('own.title')} description={t('own.line')}>
                <PanelList>
                    {roles.map((role, index) => {
                        const holders = holdersOf(people, role.id)
                        return (
                            <PanelRow
                                key={role.id}
                                link={<Link href={consoleRolePath(role.id)} />}
                                leading={
                                    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-lg" style={{ background: `color-mix(in oklab, ${roleColor(index)} 16%, var(--background))` }}>
                                        <span className="size-2.5 rounded-full" style={{ background: roleColor(index) }} />
                                    </span>
                                }
                                title={role.name}
                                description={summary(role.permissions)}
                                actions={
                                    <span className="flex items-center gap-3">
                                        <RoleFaces people={holders} max={4} className="max-sm:hidden" />
                                        <Count>{t('holders', { count: holders.length })}</Count>
                                        <Chevron />
                                    </span>
                                }
                            />
                        )
                    })}
                </PanelList>
            </Section>
            <Section title={t('builtIn.title')} description={t('builtIn.line')}>
                <PanelList>
                    {BUILT_IN_ROLES.map(role => (
                        <BuiltInRow key={role} role={role} name={tDefaults(`${role}.name`)} line={tDefaults(`${role}.summary`)} count={holdersOf(people, role).length} />
                    ))}
                </PanelList>
            </Section>
        </ConsolePage>
    )
}

const Count = ({ children }: { children: string }) => <span className="text-xs text-muted-foreground tabular-nums">{children}</span>

const Chevron = () => <ChevronRightIcon className="size-4 text-muted-foreground rtl:rotate-180" />

export function BuiltInRow({ role, name, line, count }: { role: string; name: string; line: string; count: number }) {
    const t = useTranslations('organization.consoleRoles')
    return (
        <PanelRow
            link={<Link href={consoleRolePath(role)} />}
            icon={ShieldCheckIcon}
            title={name}
            description={line}
            actions={
                <span className="flex items-center gap-3">
                    <Count>{t('holders', { count })}</Count>
                    <Badge size="xs" tone="neutral" glow={false} className="max-sm:hidden">
                        {t('builtIn.badge')}
                    </Badge>
                    <Chevron />
                </span>
            }
        />
    )
}
