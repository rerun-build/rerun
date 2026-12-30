'use client'

import { useState, type ReactNode } from 'react'

import { CoworkerEmailScreen } from '@/components/agent/email/CoworkerEmail'
import { PanelEditorBody, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelSteps } from '@/components/ui/panel-steps'

import { AddonActionsProvider } from './addon-actions'
import type { AddonMember, AddonSlug } from './addon'
import { CoworkerAddonDetail } from './AddonDetail'
import { useSlackChannels, type useAddons } from './useAddons'
import { useAddonText } from './useAddonText'

type CoworkerAddonScreenProps = { source: ReturnType<typeof useAddons>; slug: AddonSlug; coworker: AddonMember; onBack: () => void; children?: ReactNode }

/** One add-on set from the panel of a coworker: the same data as Settings › Add-ons, its own part only. */
export function CoworkerAddonScreen({ source, slug, coworker, onBack, children }: CoworkerAddonScreenProps) {
    const { t } = useAddonText()
    const [mail, setMail] = useState(false)
    useSlackChannels(slug)
    const addon = source.addons?.find(item => item.slug === slug)
    if (!addon) return null

    const closeMail = () => {
        setMail(false)
        source.reload()
    }
    return (
        <AddonActionsProvider openCoworker={() => setMail(true)}>
            <PanelSteps stepKey={mail ? 'mail' : 'addon'} depth={mail ? 1 : 0}>
                {mail ? (
                    <PanelEditorShell>
                        <PanelEditorHeader title={t('rules.whoCanWrite')} onBack={closeMail} />
                        <div className="min-h-0 flex-1 overflow-y-auto">
                            <CoworkerEmailScreen agentId={coworker.id} name={coworker.name} />
                        </div>
                    </PanelEditorShell>
                ) : (
                    <PanelEditorShell>
                        <PanelEditorHeader title={t(`name.${slug}`)} onBack={onBack} />
                        <PanelEditorBody>
                            <CoworkerAddonDetail addon={addon} coworker={coworker} onChange={source.onChange} />
                            {children}
                        </PanelEditorBody>
                    </PanelEditorShell>
                )}
            </PanelSteps>
        </AddonActionsProvider>
    )
}
