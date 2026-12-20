'use client'

import { NOTIFICATION_SCOPES, type NotificationScope } from '@/lib/notifications/prefs'
import { Badge, PanelRadioGroup, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { SCOPE_META } from './scope-meta'

const RECOMMENDED: NotificationScope = 'mine'

export function ScopeRadioList({ scope, onChange }: { scope: NotificationScope; onChange: (scope: NotificationScope) => void }) {
    const t = useTranslations('notifications.settings')
    return (
        <PanelSection label={t('scopeTitle')} description={t('scopeDetail')}>
            <PanelRadioGroup label={t('scopeTitle')}>
                {NOTIFICATION_SCOPES.map(option => (
                    <PanelRow
                        key={option}
                        icon={SCOPE_META[option].icon}
                        title={t(`scopes.${option}.label`)}
                        meta={
                            option === RECOMMENDED ? (
                                <Badge size="xs" tone="brand">
                                    {t('recommended')}
                                </Badge>
                            ) : undefined
                        }
                        description={t(`scopes.${option}.detail`)}
                        onClick={() => onChange(option)}
                        checked={scope === option}
                    />
                ))}
            </PanelRadioGroup>
        </PanelSection>
    )
}
