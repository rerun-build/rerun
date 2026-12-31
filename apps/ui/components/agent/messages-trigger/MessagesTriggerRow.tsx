'use client'

import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { MessageSquareIcon } from '@/lib/icons'
import { formatContact, formatList } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

// `mac`: undefined while its name is not known.
type MessagesTriggerItem = { id: string; names: string[] | null; mac: string | undefined; enabled: boolean }

// The iMessage triggers of a coworker, beside its add-ons and its webhooks.
export function MessagesTriggerRows({ items, onOpen, onEnabled, disabledReason }: { items: MessagesTriggerItem[]; onOpen: (id: string) => void; onEnabled: (id: string, enabled: boolean) => void; disabledReason?: string }) {
    const t = useTranslations('agent.messagesTrigger')
    const locale = useLocale()
    return (
        <PanelSection label={t('title')}>
            <PanelList>
                {items.map(item => {
                    const title =
                        item.names === null
                            ? t('any')
                            : formatList(
                                  item.names.map(name => formatContact(name, locale)),
                                  locale
                              )
                    return (
                        <PanelRow
                            key={item.id}
                            icon={MessageSquareIcon}
                            title={title}
                            description={item.mac}
                            onClick={() => onOpen(item.id)}
                            actions={
                                <span className="flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                                    <TooltipDisabledReason reason={disabledReason}>
                                        <Switch checked={item.enabled} disabled={!!disabledReason} aria-label={title} onCheckedChange={enabled => onEnabled(item.id, enabled)} />
                                    </TooltipDisabledReason>
                                </span>
                            }
                        />
                    )
                })}
            </PanelList>
        </PanelSection>
    )
}
