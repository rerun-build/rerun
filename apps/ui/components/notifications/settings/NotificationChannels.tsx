'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { Bell, ChevronRightIcon, CreditCard, MailIcon, Package, Play, Volume2, type LucideIcon } from '@/lib/icons'
import { playNotificationSound } from '@/lib/notifications/browser'
import { EMAIL_CATEGORIES, type EmailCategory, type NotificationPrefs } from '@/lib/notifications/prefs'
import { cn } from '@/lib/utils'
import { isWhiteLabel } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

type Channel = 'toast' | 'sound' | 'email'

export type ChannelPrefs = Pick<NotificationPrefs, 'scope' | Channel>

export function NotificationChannels({ prefs, onChange }: { prefs: ChannelPrefs; onChange: (patch: Partial<Pick<NotificationPrefs, Channel>>) => void }) {
    const t = useTranslations('notifications.settings.channels')
    const silent = prefs.scope === 'nothing'
    const silentReason = silent ? t('silentReason') : undefined
    return (
        <PanelSection label={t('title')} description={t(silent ? 'silentDetail' : 'detail')}>
            <PanelList>
                <PanelToggle icon={Bell} title={t('toast.label')} description={t('toast.description')} checked={prefs.toast && !silent} disabledReason={silentReason} onCheckedChange={toast => onChange({ toast })} />
                <PanelToggle
                    icon={Volume2}
                    title={t('sound.label')}
                    description={t('sound.description')}
                    checked={prefs.sound && !silent}
                    disabledReason={silentReason}
                    onCheckedChange={sound => onChange({ sound })}
                    trailing={
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('sound.play')} disabled={silent} onClick={() => playNotificationSound()} className="text-muted-foreground hover:text-foreground">
                            <Play />
                        </Button>
                    }
                />
                <PanelToggle icon={MailIcon} title={t('email.label')} description={t('email.description')} checked={prefs.email && !silent} disabledReason={silentReason} onCheckedChange={email => onChange({ email })} />
            </PanelList>
        </PanelSection>
    )
}

const CATEGORY_ICONS: Record<EmailCategory, LucideIcon> = {
    billing: CreditCard,
    product: Package,
}

export function AccountEmails({ email, categories, onChange }: { email: string | null; categories: NotificationPrefs['categories']; onChange: (category: EmailCategory, value: boolean) => void }) {
    const t = useTranslations('notifications.settings.accountEmails')
    const credits = useWorkspaceFeature('credits')
    const billing = credits ? 'billing' : 'billingNoCredits'
    // Rerun's news and its billing notices: neither is sent about a workspace an organization runs.
    if (isWhiteLabel(useBrand())) return null
    return (
        <PanelSection label={t('title')} description={email ? t('sentTo', { email }) : t('sameEverywhere')}>
            <PanelList>
                {EMAIL_CATEGORIES.map(category => {
                    const off = category === 'billing' && !categories.billing
                    return (
                        <PanelToggle
                            key={category}
                            icon={CATEGORY_ICONS[category]}
                            title={t(`${category}.label`)}
                            description={
                                <motion.span key={String(off)} {...MOTION.fade} className={cn('block', off && 'text-warning')}>
                                    {off ? t(`${billing}.off`) : t(`${category === 'billing' ? billing : category}.description`)}
                                </motion.span>
                            }
                            checked={categories[category]}
                            onCheckedChange={value => onChange(category, value)}
                        />
                    )
                })}
            </PanelList>
        </PanelSection>
    )
}

// The coworkers' alerts are set per workspace, not with the account's emails.
export function CoworkerAlertsLink({ onOpen }: { onOpen: () => void }) {
    const t = useTranslations('notifications.settings.accountEmails.coworkerAlerts')
    return (
        <PanelSection label={t('title')} description={t('description')}>
            <PanelList>
                <PanelRow icon={Bell} title={t('row')} description={t('rowHint')} actions={<ChevronRightIcon className="size-4 text-muted-foreground rtl:rotate-180" />} onClick={onOpen} />
            </PanelList>
        </PanelSection>
    )
}
