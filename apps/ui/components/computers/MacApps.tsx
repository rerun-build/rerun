'use client'

import { MAC_APP_PERMISSIONS, type DesktopMacAppState, type MacApp, type MacPermission } from '@rerun/contracts'
import { GlassStatus, Icon, PanelList, PanelSection, PanelToggle } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'

import { Button } from '@/components/ui/button'
import { CalendarIcon, ExternalLinkIcon, FileTextIcon, ListChecksIcon, MailIcon, MessageSquareIcon, UserRoundIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

const APP_ICONS: Record<MacApp, ComponentType<{ className?: string }>> = {
    reminders: ListChecksIcon,
    notes: FileTextIcon,
    messages: MessageSquareIcon,
    mail: MailIcon,
    contacts: UserRoundIcon,
    calendar: CalendarIcon,
}

// The kit glyph stands in for an app until the desktop app has read its own icon on the Mac.
type MacAppsProps = {
    apps: readonly DesktopMacAppState[]
    onEnabledChange: (app: MacApp, enabled: boolean) => void
    onOpenPermission: (permission: MacPermission) => void
}

function AppIcon({ state }: { state: DesktopMacAppState }) {
    const fade = cn('shrink-0 transition-opacity ease-standard duration-(--motion-fast)', !state.enabled && 'opacity-35')
    if (!state.icon) return <Icon icon={APP_ICONS[state.app]} className={fade} />
    return <img src={state.icon} alt="" draggable={false} className={cn('size-10 object-contain', fade)} />
}

function PermissionLine({ permission, granted, onOpen }: { permission: MacPermission; granted: boolean; onOpen: () => void }) {
    const t = useTranslations('computers.thisComputer.macApps')
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg bg-background/60 px-3 py-2 text-xs">
            <span className="font-medium text-foreground">{t(`permissions.${permission}`)}</span>
            {granted ? (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                    <GlassStatus />
                    {t('allowed')}
                </span>
            ) : (
                <Button size="xs" variant="outline" onClick={onOpen}>
                    {t('openSettings')}
                    <ExternalLinkIcon className="size-3" />
                </Button>
            )}
        </div>
    )
}

// The Mac apps a coworker may use on this computer, set on the computer itself like Screen control.
export function MacApps({ apps, onEnabledChange, onOpenPermission }: MacAppsProps) {
    const t = useTranslations('computers.thisComputer.macApps')
    const someOff = apps.some(state => !state.enabled)
    return (
        <PanelSection
            label={t('heading')}
            aside={
                someOff && (
                    <Button size="xs" variant="outline" onClick={() => apps.filter(state => !state.enabled).forEach(state => onEnabledChange(state.app, true))}>
                        {t('turnAllOn')}
                    </Button>
                )
            }
        >
            <PanelList>
                {apps.map(state => (
                    <PanelToggle
                        key={state.app}
                        data-testid={`mac-app-${state.app}`}
                        leading={<AppIcon state={state} />}
                        title={t(`apps.${state.app}.label`)}
                        description={t(`apps.${state.app}.does`)}
                        checked={state.enabled}
                        onCheckedChange={enabled => onEnabledChange(state.app, enabled)}
                    >
                        <div className="space-y-1.5">
                            {MAC_APP_PERMISSIONS[state.app].map(permission => (
                                <PermissionLine key={permission} permission={permission} granted={!!state.granted[permission]} onOpen={() => onOpenPermission(permission)} />
                            ))}
                        </div>
                    </PanelToggle>
                ))}
            </PanelList>
        </PanelSection>
    )
}
