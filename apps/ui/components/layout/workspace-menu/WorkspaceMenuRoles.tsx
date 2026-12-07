'use client'

import { WorkspacePowerMenuItems, type PowerAction } from '@/components/layout/WorkspacePowerControl'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { BadgeCheck, FlaskConical, GaugeIcon, GridIcon, IdCardIcon, LayersIcon, Loader2Icon, PlusIcon, ShieldCheckIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useCreatorStore } from '@/stores/creator.store'
import { ADMIN_URL } from '@rerun/cloud/admin'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

function TemplatesSubmenu() {
    const t = useTranslations('layout.workspaceMenu')
    // In a store rather than here: the return from Stripe's hosted onboarding lands on the home
    // page and has to reopen this panel on its payouts pane.
    const openCreator = useCreatorStore(s => s.openCreator)
    const setCreateTemplateOpen = useCreatorStore(s => s.setCreateOpen)
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-muted-foreground">
                <LayersIcon className="size-4" />
                {t('templates')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
                <DropdownMenuItem onSelect={() => openCreator()} className="gap-2 text-muted-foreground">
                    <GridIcon className="size-4" />
                    {t('myTemplates')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setCreateTemplateOpen(true)} className="gap-2 text-muted-foreground">
                    <PlusIcon className="size-4" />
                    {t('newTemplate')}
                </DropdownMenuItem>
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}

function ExpertSubmenu({ sandbox, entering, onEnterSandbox, hasPublicProfile, onOpenProfile }: { sandbox: boolean; entering: boolean; onEnterSandbox: () => void; hasPublicProfile: boolean; onOpenProfile: () => void }) {
    const t = useTranslations('layout.workspaceMenu')
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className={cn('gap-2', sandbox ? 'text-primary' : 'text-muted-foreground')}>
                <BadgeCheck className="size-4" />
                {t('expert')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
                <DropdownMenuItem disabled={entering || sandbox} onSelect={() => onEnterSandbox()} className={cn('gap-2', sandbox ? 'text-primary' : 'text-primary/90 focus:text-primary')}>
                    {entering ? <Loader2Icon className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
                    <span className="flex-1">{entering ? t('preparingSandbox') : t('sandbox')}</span>
                </DropdownMenuItem>
                {hasPublicProfile && (
                    <DropdownMenuItem onSelect={onOpenProfile} className="gap-2 text-muted-foreground">
                        <IdCardIcon className="size-4" />
                        {t('publicProfile')}
                    </DropdownMenuItem>
                )}
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}

// The admin panel and the machine controls belong to Rerun Cloud; a self-hosted install has neither.
function AdminSubmenu({ onPickPower }: { onPickPower: (action: PowerAction) => void }) {
    const t = useTranslations('layout.workspaceMenu')
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-muted-foreground">
                <ShieldCheckIcon className="size-4" />
                {t('admin')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48">
                <DropdownMenuItem asChild className="gap-2 text-muted-foreground">
                    <Link href={`${ADMIN_URL}/admin`}>
                        <GaugeIcon className="size-4" />
                        {t('adminPanel')}
                    </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <WorkspacePowerMenuItems onPick={onPickPower} />
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}

export function WorkspaceMenuRoles({
    showTemplates,
    showExpert,
    showAdmin,
    sandbox,
    entering,
    onEnterSandbox,
    hasPublicProfile,
    onOpenProfile,
    onPickPower,
}: {
    showTemplates: boolean
    showExpert: boolean
    showAdmin: boolean
    sandbox: boolean
    entering: boolean
    onEnterSandbox: () => void
    hasPublicProfile: boolean
    onOpenProfile: () => void
    onPickPower: (action: PowerAction) => void
}) {
    return (
        <>
            {showTemplates && <TemplatesSubmenu />}
            {showExpert && <ExpertSubmenu sandbox={sandbox} entering={entering} onEnterSandbox={onEnterSandbox} hasPublicProfile={hasPublicProfile} onOpenProfile={onOpenProfile} />}
            {showAdmin && <AdminSubmenu onPickPower={onPickPower} />}
        </>
    )
}
