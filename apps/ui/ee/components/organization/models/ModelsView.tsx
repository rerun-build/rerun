'use client'

import type { AiLevelInput, AiProfile, OpenRouterModel, OrganizationModelKey, UpdateModelKey } from '@rerun/contracts'
import { AnimatedList, AnimatedListItem, MOTION } from '@rerun/ui/motion'
import { PanelList } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import type { AiModelsPage, CustomAiClient } from '@/ee/services/organization-ai-profiles.service'
import { PlusIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { LISTED } from '../page/listed'
import { Section } from '../parts'
import type { ConsoleResult, WriteBlock } from '../types'
import { AiProfileDialog, type AddModelKey } from './AiProfileDialog'
import { CustomClients } from './CustomClients'
import { KeyRow } from './KeyRow'
import { ModelKeyDialog } from './ModelKeyDialog'
import { MonthlyCap } from './MonthlyCap'
import { ProfileRow } from './ProfileRow'

type ModelsViewProps = {
    page: AiModelsPage
    openRouterModels: OpenRouterModel[]
    clientIcons?: ReadonlyMap<number, string | null>
    block: WriteBlock | null
    onNewProfile?: () => void
    // `profile` null: a new one.
    onSaveProfile: (profile: AiProfile | null, input: { name: string; levels: AiLevelInput[] }) => Promise<ConsoleResult>
    onMakeDefault: (profile: AiProfile) => void
    onDeleteProfile: (profile: AiProfile) => void
    onDeleteBlocked?: () => void
    onAddKey: AddModelKey
    onChangeKey: (key: OrganizationModelKey, change: UpdateModelKey) => Promise<ConsoleResult>
    onDeleteKey: (key: OrganizationModelKey) => void
    onSaveCap: (capUsd: number | null) => Promise<ConsoleResult>
    onFollow: (client: CustomAiClient, profile: AiProfile) => void
    // What is saved on its own under the models.
    children?: ReactNode
}

type Shown<Item> = { open: boolean; item: Item | null }

const noop = () => {}

// What the coworkers of the clients run on, and who pays for it: the AI profiles, the keys they draw on, the cap of
// those keys, and the clients on none of them.
export function ModelsView({ page, openRouterModels, clientIcons, block, onNewProfile = noop, onSaveProfile, onMakeDefault, onDeleteProfile, onDeleteBlocked = noop, onAddKey, onChangeKey, onDeleteKey, onSaveCap, onFollow, children }: ModelsViewProps) {
    const t = useTranslations('organization.models')
    const held = useHeldBy(block)
    // What a dialog shows stays while it closes.
    const [profile, setProfile] = useState<Shown<AiProfile>>({ open: false, item: null })
    const [modelKey, setModelKey] = useState<Shown<OrganizationModelKey>>({ open: false, item: null })
    const { profiles, keys, monthlyCapUsd, customClients } = page
    const fallback = profiles.find(candidate => candidate.isDefault)
    const capped = keys.length > 0 || monthlyCapUsd !== null

    const newProfile = () => {
        onNewProfile()
        setProfile({ open: true, item: null })
    }

    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <motion.div {...MOTION.rise} className="flex min-w-0 flex-col gap-10">
                <Section
                    title={t('profiles.title')}
                    description={t('profiles.line')}
                    actions={
                        <Button variant="outline" size="sm" onClick={held.guard(newProfile)}>
                            <PlusIcon />
                            {t('profiles.new')}
                        </Button>
                    }
                >
                    <PanelList>
                        <AnimatedList appearOnMount={false}>
                            {profiles.map(item => (
                                <AnimatedListItem key={item.id} className={LISTED}>
                                    <ProfileRow profile={item} keys={keys} openRouterModels={openRouterModels} held={held} onEdit={edited => setProfile({ open: true, item: edited })} onMakeDefault={onMakeDefault} onDelete={onDeleteProfile} onDeleteBlocked={onDeleteBlocked} />
                                </AnimatedListItem>
                            ))}
                        </AnimatedList>
                    </PanelList>
                </Section>

                <Section
                    title={t('keys.title')}
                    description={t('keys.line')}
                    actions={
                        <Button variant="outline" size="sm" onClick={held.guard(() => setModelKey({ open: true, item: null }))}>
                            <PlusIcon />
                            {t('keys.add')}
                        </Button>
                    }
                >
                    {keys.length > 0 && (
                        <PanelList>
                            <AnimatedList appearOnMount={false}>
                                {keys.map(item => (
                                    <AnimatedListItem key={item.id} className={LISTED}>
                                        <KeyRow modelKey={item} profiles={profiles} held={held} onEdit={edited => setModelKey({ open: true, item: edited })} onDelete={onDeleteKey} />
                                    </AnimatedListItem>
                                ))}
                            </AnimatedList>
                        </PanelList>
                    )}
                </Section>

                <AnimatePresence initial={false}>
                    {capped && (
                        <motion.div key="cap" {...MOTION.fade}>
                            <Section title={t('cap.title')}>
                                <MonthlyCap capUsd={monthlyCapUsd} held={held} onSave={onSaveCap} />
                            </Section>
                        </motion.div>
                    )}
                </AnimatePresence>

                {fallback && customClients.length > 0 && (
                    <Section title={t('custom.title')} description={t('custom.line')} meta={customClients.length}>
                        <CustomClients clients={customClients.map(client => ({ ...client, iconUrl: clientIcons?.get(client.id) ?? null }))} fallback={fallback} held={held} onFollow={client => onFollow(client, fallback)} />
                    </Section>
                )}

                {children}
            </motion.div>

            <AiProfileDialog open={profile.open} profile={profile.item} keys={keys} openRouterModels={openRouterModels} onOpenChange={open => setProfile(current => ({ ...current, open }))} onSave={input => onSaveProfile(profile.item, input)} onAddKey={onAddKey} />
            <ModelKeyDialog
                open={modelKey.open}
                modelKey={modelKey.item}
                onOpenChange={open => setModelKey(current => ({ ...current, open }))}
                onSave={({ name, key }) => (modelKey.item ? onChangeKey(modelKey.item, { name, ...(key && { key }) }) : onAddKey({ name, key }))}
            />
        </ConsolePage>
    )
}
