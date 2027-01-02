'use client'

import type { AiLevelInput, AiProfile, OpenRouterModel, OrganizationModelKey } from '@rerun/contracts'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { ModelLogo } from '@/components/usage/usage-directory'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { ChevronRightIcon, EllipsisIcon, KeyIcon, PlusIcon, StarIcon, Trash2Icon, UsersIcon, WalletIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { useEntryText } from '../model-catalog'
import { ClientLogos } from '../page/ClientLogos'
import { ConsolePage } from '../page/ConsolePage'
import type { AddModelKey } from './AiProfileDialog'
import { DefaultBadge } from './AiProfileList'
import { KeyRow } from './KeyRow'
import { draftsOf, freeTiers, isComplete, levelOf, newDraft, withModel, withSource, withTier, type LevelDraft } from './level-draft'
import { modelIdOf, payersOf, useSourceName } from './level-models'
import { LevelRow } from './LevelRow'
import { ModelKeyDialog } from './ModelKeyDialog'
import { PayerMark } from './ProfileParts'

type Client = { id: number; name: string; iconUrl: string | null }

export type ModelsProposalProps = {
    profiles: AiProfile[]
    keys: OrganizationModelKey[]
    clients: Client[]
    credits: string
    openRouterModels: OpenRouterModel[]
    held: WriteGuard
    onNew: () => void
    onSaveProfile: (profile: AiProfile, levels: AiLevelInput[]) => void
    onClients: (profile: AiProfile) => void
    onMakeDefault: (profile: AiProfile) => void
    onDeleteProfile: (profile: AiProfile) => void
    onAddKey: AddModelKey
    onDeleteKey: (key: OrganizationModelKey) => void
}

export const aiProfilePath = (id: string) => `${CONSOLE_SECTIONS.models}/${id}`

const clientsOn = (profile: AiProfile, clients: Client[]) => clients.filter(client => profile.workspaceIds.includes(client.id))

const showsDefault = ({ isDefault, name }: AiProfile) => isDefault && name !== 'Default'

function NewProfile({ held, onNew }: Pick<ModelsProposalProps, 'held' | 'onNew'>) {
    const t = useTranslations('organization.models.profiles')
    return (
        <Button onClick={held.guard(onNew)} className="max-sm:w-full">
            <PlusIcon />
            {t('new')}
        </Button>
    )
}

// What pays for the models: the credits, always there, then the agency's own OpenRouter keys and their cap.
function Payers({ profiles, keys, credits, held, onAddKey, onDeleteKey }: ModelsProposalProps) {
    const t = useTranslations('organization.models')
    const [adding, setAdding] = useState(false)
    const addKey = (
        <Button variant="outline" size="sm" onClick={held.guard(() => setAdding(true))}>
            {t('keys.add')}
        </Button>
    )
    return (
        <PanelSection label="Who pays for the models">
            <PanelList>
                <PanelRow leading={<PayerTile keyId={null} />} title={t('source.credits')} description={`${credits} left`} />
                {keys.map(key => (
                    <KeyRow key={key.id} modelKey={key} profiles={profiles} held={held} onEdit={() => {}} onDelete={onDeleteKey} />
                ))}
                <PanelRow icon={KeyIcon} title={keys.length > 0 ? 'Another OpenRouter key' : 'Your own OpenRouter key'} description={keys.length > 0 ? undefined : 'Pay OpenRouter directly instead of using credits'} actions={addKey} />
                {keys.length > 0 && (
                    <PanelRow icon={WalletIcon} title="Monthly cap per client" description="On your OpenRouter keys" actions={<Input aria-label="Monthly cap per client, in dollars" inputMode="decimal" placeholder={t('cap.none')} className="h-8 w-28 text-end" />} />
                )}
            </PanelList>
            <ModelKeyDialog open={adding} modelKey={null} onOpenChange={setAdding} onSave={onAddKey} />
        </PanelSection>
    )
}

function PayerTile({ keyId }: { keyId: string | null }) {
    return (
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background ring-1 ring-border/60">
            <PayerMark keyId={keyId} className="size-4.5" />
        </span>
    )
}

// The profiles in one list, each leading to its own page, then what pays for them.
export function ModelsListPage(props: ModelsProposalProps) {
    const t = useTranslations('organization.models')
    const { profiles, keys, clients } = props
    const sourceName = useSourceName(keys)
    return (
        <ConsolePage title={t('title')} lead="The AI models your clients’ coworkers run on." aside={<NewProfile {...props} />}>
            <PanelSection label={t('profiles.title')} description="Each client follows one.">
                <PanelList>
                    {profiles.map(profile => (
                        <PanelRow
                            key={profile.id}
                            link={<Link href={aiProfilePath(profile.id)} />}
                            leading={<ModelStack profile={profile} />}
                            title={
                                <span className="flex items-center gap-2">
                                    {profile.name}
                                    {showsDefault(profile) && <DefaultBadge />}
                                </span>
                            }
                            description={`Paid with ${payersOf(profile.levels).map(sourceName).join(', ')}`}
                            actions={
                                <span className="flex items-center gap-3">
                                    <ClientLogos clients={clientsOn(profile, clients)} className="max-sm:hidden" />
                                    <span className="text-xs text-muted-foreground tabular-nums">{profile.workspaceIds.length} clients</span>
                                    <ChevronRightIcon className="size-4 text-muted-foreground rtl:rotate-180" />
                                </span>
                            }
                        />
                    ))}
                </PanelList>
            </PanelSection>
            <Payers {...props} />
        </ConsolePage>
    )
}

function ModelStack({ profile }: { profile: AiProfile }) {
    const models = [...new Set(profile.levels.map(modelIdOf))].slice(0, 3)
    return (
        <span aria-hidden className="flex w-16 shrink-0 -space-x-2 max-sm:hidden">
            {models.map(model => (
                <span key={model} className="flex size-8 items-center justify-center rounded-full bg-background ring-1 ring-border/70">
                    <ModelLogo model={model} small />
                </span>
            ))}
        </span>
    )
}

// One profile on its page: its levels as a table the agency edits in place.
export function AiProfilePage({ profile, ...props }: ModelsProposalProps & { profile: AiProfile }) {
    const t = useTranslations('organization.models')
    const { keys, clients, openRouterModels, onSaveProfile, onClients, onAddKey, held } = props
    const mine = clientsOn(profile, clients)
    return (
        <ConsolePage back={{ label: t('title'), href: CONSOLE_SECTIONS.models!, always: true }} title={profile.name} aside={!profile.isDefault && <AiProfileMenu profile={profile} {...props} />}>
            <div className="flex w-full flex-col gap-8">
                <PanelList>
                    <PanelRow icon={UsersIcon} title={`${mine.length} clients`} description={mine.map(client => client.name).join(', ')} actions={<Button variant="outline" size="sm" onClick={held.guard(() => onClients(profile))}>Choose clients</Button>} />
                </PanelList>
                <LevelTable profile={profile} keys={keys} openRouterModels={openRouterModels} onSave={levels => onSaveProfile(profile, levels)} onAddKey={onAddKey} />
            </div>
        </ConsolePage>
    )
}

function AiProfileMenu({ profile, held, onMakeDefault, onDeleteProfile }: Pick<ModelsProposalProps, 'held' | 'onMakeDefault' | 'onDeleteProfile'> & { profile: AiProfile }) {
    const t = useTranslations('organization.models.profiles')
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t('more', { name: profile.name })} className="text-muted-foreground">
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={held.allow(() => onMakeDefault(profile))}>
                    <StarIcon />
                    {t('makeDefault')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" disabled={profile.workspaceIds.length > 0} onSelect={held.allow(() => onDeleteProfile(profile))}>
                    <Trash2Icon />
                    {t('delete')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

type LevelTableProps = Pick<ModelsProposalProps, 'keys' | 'openRouterModels' | 'onAddKey'> & { profile: AiProfile; onSave: (levels: AiLevelInput[]) => void }

function LevelTable({ profile, keys, openRouterModels, onSave, onAddKey }: LevelTableProps) {
    const t = useTranslations('organization.models')
    const textOf = useEntryText()
    const [drafts, setDrafts] = useState(() => draftsOf(profile.levels, textOf, true))
    const [dirty, setDirty] = useState(false)
    const [keyFor, setKeyFor] = useState<number | null>(null)
    const change = (next: LevelDraft[]) => {
        setDrafts(next)
        setDirty(true)
    }
    const update = (row: number, edit: (draft: LevelDraft) => LevelDraft) => change(drafts.map(draft => (draft.row === row ? edit(draft) : draft)))
    const add = () => {
        const draft = newDraft(drafts, keys.map(key => key.id), textOf)
        if (draft) change([...drafts, draft])
        else setKeyFor(-1)
    }
    return (
        <PanelSection label={t('dialog.levels')} description="What a coworker can run on.">
            <div className="grid grid-cols-[8rem_minmax(0,11rem)_minmax(0,1fr)_4.25rem] gap-2 px-0.5 text-xs text-muted-foreground max-sm:hidden">
                <span>Level</span>
                <span>Paid with</span>
                <span>Model</span>
            </div>
            <AnimatePresence initial={false}>
                {drafts.map(draft => (
                    <motion.div key={draft.row} {...MOTION.collapse} className="-mx-1 overflow-hidden px-1 pt-0.5">
                        <LevelRow
                            draft={draft}
                            tiers={freeTiers(drafts, draft)}
                            keys={keys}
                            openRouterModels={openRouterModels}
                            onText={text => update(draft.row, current => ({ ...current, ...text }))}
                            onSource={keyId => update(draft.row, current => withSource(current, keyId, drafts, textOf))}
                            onTier={tier => update(draft.row, current => withTier(current, tier, textOf))}
                            onModel={model => update(draft.row, current => withModel(current, model, drafts, textOf))}
                            onAddKey={() => setKeyFor(draft.row)}
                            onRemove={drafts.length > 1 ? () => change(drafts.filter(other => other.row !== draft.row)) : undefined}
                        />
                    </motion.div>
                ))}
            </AnimatePresence>
            <Button variant="outline" size="sm" className="self-start" onClick={add}>
                <PlusIcon />
                {t('dialog.addLevel')}
            </Button>
            <UnsavedChangesBar
                dirty={dirty}
                saving={false}
                error={drafts.every(isComplete) ? null : t('level.pickModel')}
                onSave={() => {
                    onSave(drafts.map(draft => levelOf(draft, textOf)))
                    setDirty(false)
                }}
                onDiscard={() => {
                    setDrafts(draftsOf(profile.levels, textOf, true))
                    setDirty(false)
                }}
            />
            <ModelKeyDialog open={keyFor !== null} modelKey={null} onOpenChange={open => !open && setKeyFor(null)} onSave={onAddKey} />
        </PanelSection>
    )
}
