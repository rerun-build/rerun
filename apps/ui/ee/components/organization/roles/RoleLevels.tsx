'use client'

import { track } from '@rerun/analytics/client'
import { permissionOpen, type PermissionKey, type WorkspaceFeatures } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { PanelList, PanelRow, ScrollFade, Segmented } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { GROUP_ICONS, groupLevel, levelTiers, PERMISSION_GROUPS, TIER_NAMES, withGroupLevel, type PermissionGroup, type Tier } from '@/components/settings/roles/permission-catalog'

type Level = 'none' | (typeof TIER_NAMES)[Tier]
const TIER_OF = { read: 1, write: 2, manage: 3 } as const satisfies Record<Exclude<Level, 'none'>, Tier>

const nameOf = (tier: Tier | 'none'): Level => (tier === 'none' ? 'none' : TIER_NAMES[tier])

export type LevelChange = { group: PermissionGroup['id']; level: Level; permissions: PermissionKey[] }

// `onChange` absent: a role this page only shows.
type RoleLevelsProps = { permissions: readonly PermissionKey[]; features: WorkspaceFeatures; onChange?: (change: LevelChange) => void }

// One row per part of a workspace and the level the role has there. A part the default access profile closes says so:
// no level gives it back.
export function RoleLevels({ permissions, features, onChange }: RoleLevelsProps) {
    const t = useTranslations('organization.consoleRoles')
    const tRoles = useTranslations('dialogs.roles')
    const granted = new Set(permissions)
    return (
        <PanelList>
            {PERMISSION_GROUPS.map(group => {
                const name = tRoles(`groups.${group.id}`)
                const level = groupLevel(group, granted)
                const closed = group.permissions.every(permission => !permissionOpen(features, permission.key))
                const pick = (next: Level) => onChange?.({ group: group.id, level: next, permissions: withGroupLevel([...permissions], group, next === 'none' ? 'none' : TIER_OF[next]) })
                return (
                    <PanelRow
                        key={group.id}
                        icon={GROUP_ICONS[group.id]}
                        title={
                            <span className="inline-flex items-center gap-0.5">
                                {name}
                                <LevelsHint group={group} name={name} features={features} />
                            </span>
                        }
                        description={t(`parts.${group.id}`)}
                        footer={closed ? t('closed') : undefined}
                        actions={
                            onChange ? (
                                <Segmented variant="compact" label={name} options={(['none', ...levelTiers(group)] as const).map(tier => ({ value: nameOf(tier), label: tRoles(`levels.${nameOf(tier)}`) }))} value={level === 'custom' ? null : nameOf(level)} onChange={pick} />
                            ) : (
                                <span className="text-xs text-muted-foreground">{level === 'custom' ? tRoles('custom') : tRoles(`levels.${nameOf(level)}`)}</span>
                            )
                        }
                    />
                )
            })}
        </PanelList>
    )
}

function LevelsHint({ group, name, features }: { group: PermissionGroup; name: string; features: WorkspaceFeatures }) {
    const t = useTranslations('organization.consoleRoles')
    const tRoles = useTranslations('dialogs.roles')
    return (
        <InfoHint about={name} onOpen={() => track('org_role_info_opened', { group: group.id })}>
            <ScrollFade className="max-h-[min(24rem,60dvh)]" contentClassName="flex flex-col gap-3 text-xs">
                <p className="text-muted-foreground">{t('info.none', { level: tRoles('levels.none') })}</p>
                {levelTiers(group).map((tier, index) => (
                    <div key={tier} className="flex flex-col gap-1">
                        <p className="font-medium">{t('info.level', { level: tRoles(`levels.${TIER_NAMES[tier]}`) })}</p>
                        <ul className="flex flex-col gap-0.5 text-pretty text-muted-foreground">
                            {group.permissions
                                .filter(permission => permission.tier === tier)
                                .map(({ key }) => (
                                    <li key={key}>
                                        {tRoles(`permissions.${key}`)}
                                        {!permissionOpen(features, key) && <span className="block text-muted-foreground/70">{t('closed')}</span>}
                                    </li>
                                ))}
                            {index > 0 && <li>{t('info.above')}</li>}
                        </ul>
                    </div>
                ))}
            </ScrollFade>
        </InfoHint>
    )
}
