'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { CaptureAgentsDialog } from '@/components/templates/capture/CaptureAgentsDialog'
import {
    addLibraryTemplateAction,
    deleteOrganizationTemplateAction,
    installTemplateInClientsAction,
    listOrganizationTemplatesAction,
    setOrganizationTemplateReachAction,
    updateOrganizationTemplateAction,
} from '@/ee/actions/organization-templates.actions'
import { CONSOLE_NEW_WORKSPACE, consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import type { OrganizationTemplates } from '@/ee/services/organization-console-templates.service'
import type { LibraryTemplate } from '@/lib/templates/library'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { NewTemplateDialog } from '../NewTemplateDialog'
import type { ConsoleTemplate, TemplateReach } from '../types'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { useOpenClient } from '../useOpenClient'
import { captureActions, type Capturing } from './capture-actions'
import type { InstallInClients } from './InstallInClientsDialog'
import { RerunLibraryDialog } from './RerunLibraryDialog'
import { clientsWithOne, firstStepOf, hasCoworkers, isInstalling } from './standing'
import { TemplatesView } from './TemplatesView'

type NewFrom = 'button' | 'task' | 'library'

export function TemplatesScreen({ initial }: { initial: OrganizationTemplates }) {
    const t = useTranslations('organization.templates')
    const router = useRouter()
    const block = useWriteBlock()
    const { workspaces, billingNotice, reload: reloadConsole } = useConsole()
    const { data, expect, reload } = useConsoleData<OrganizationTemplates>(initial, listOrganizationTemplatesAction, { waiting: isInstalling })
    const { pending, run, change } = useConsoleChange<'open'>(() => Promise.all([reload(), reloadConsole()]))
    const openClient = useOpenClient(run, 'templates', () => 'open')
    const [naming, setNaming] = useState<{ from?: number } | null>(null)
    const [capturing, setCapturing] = useState<Capturing | null>(null)
    const [savedName, setSavedName] = useState<string | null>(null)
    const [browsing, setBrowsing] = useState(false)
    const [adding, setAdding] = useState<string | null>(null)

    const trial = billingNotice?.status === 'trialing'
    const hasClients = workspaces.length > 0
    const step = firstStepOf(workspaces)

    const [seen] = useState({ template_count: initial.templates.length, installed_client_count: clientsWithOne(initial.templates), has_clients: hasClients, is_trial: trial })
    useEffect(() => track('org_templates_viewed', seen), [seen])

    const expectTemplate = (id: string, patch: Partial<ConsoleTemplate>) => expect(({ templates }) => ({ templates: templates.map(other => (other.id === id ? { ...other, ...patch } : other)) }))

    const startNew = (source: NewFrom, from?: number) => {
        track('org_template_new_opened', { source })
        setNaming({ from })
    }

    const changeReach = async (template: ConsoleTemplate, reach: TemplateReach) => {
        const undo = expectTemplate(template.id, { reach })
        if (!(await change(() => setOrganizationTemplateReachAction(template.id, reach), undo)).ok) return
        track('org_template_reach_changed', { from: template.reach.kind, to: reach.kind, chosen_count: reach.kind === 'chosen' ? reach.workspaceIds.length : 0 })
        toast.success(t('toasts.reach', { name: template.name }))
    }

    const remove = async (template: ConsoleTemplate) => {
        const undo = expect(({ templates }) => ({ templates: templates.filter(other => other.id !== template.id) }))
        if ((await change(() => deleteOrganizationTemplateAction(template.id), undo)).ok) toast.success(t('toasts.deleted', { name: template.name }))
    }

    const install: InstallInClients = async (template, workspaceIds, keepOff) => {
        const result = await change(() => installTemplateInClientsAction(template.id, workspaceIds, keepOff))
        if (result.ok) {
            track('org_template_installed', { client_count: workspaceIds.length })
            toast.info(t('toasts.installing', { name: template.name, count: workspaceIds.length }))
        }
        return result
    }

    const browse = () => {
        track('rerun_library_opened', { is_trial: trial, has_clients: hasClients })
        setBrowsing(true)
    }

    const add = async (template: LibraryTemplate) => {
        setAdding(template.id)
        const { ok } = await change(() => addLibraryTemplateAction(template.id))
        setAdding(null)
        if (!ok) return
        track('rerun_template_added', { rerun_template_slug: template.slug, coworker_count: template.agentCount, is_trial: trial })
        toast.success(t('toasts.added', { name: template.title }))
    }

    // The button under the library: a template of one's own, or what it takes to have one.
    const scratch = {
        save: { label: t('new'), start: () => startNew('library') },
        hire: { label: t('first.open', { name: step.client?.name ?? '' }), start: () => void (step.client && openClient(step.client)) },
        create: { label: t('first.createClient', { trial: String(trial) }), start: () => router.push(CONSOLE_NEW_WORKSPACE) },
    }[step.kind]

    const captured = () => {
        void reload()
        if (capturing?.kind === 'again') toast.success(t('toasts.recaptured', { name: capturing.name }))
        if (capturing?.kind !== 'new') return
        setSavedName(capturing.template.name)
        toast.success(t('toasts.saved', { name: capturing.template.name }))
    }

    return (
        <>
            <TemplatesView
                templates={data.templates}
                workspaces={workspaces}
                trial={trial}
                block={block}
                savedName={savedName}
                openingClient={pending === 'open'}
                clientHref={consoleWorkspacePath}
                onBrowse={browse}
                onNew={client => startNew(client ? 'task' : 'button', client?.id)}
                onOpenClient={client => void openClient(client)}
                onSaveTexts={(template, texts) => change(() => updateOrganizationTemplateAction(template.id, texts))}
                onReachOpen={template => track('org_template_reach_opened', { reach_kind: template.reach.kind })}
                onReachChange={changeReach}
                onInstall={install}
                onRecapture={template => template.source && setCapturing({ kind: 'again', templateId: template.id, name: template.name, workspaceId: template.source.id, chiefOfStaffInstall: template.chiefOfStaffInstall })}
                onDelete={remove}
            />
            <RerunLibraryDialog
                open={browsing}
                onOpenChange={setBrowsing}
                templates={data.templates}
                adding={adding}
                onAdd={add}
                scratchLabel={scratch.label}
                onScratch={() => {
                    setBrowsing(false)
                    scratch.start()
                }}
            />
            <NewTemplateDialog
                open={naming !== null}
                onOpenChange={open => !open && setNaming(null)}
                workspaces={workspaces.filter(hasCoworkers)}
                from={naming?.from}
                onContinue={template => {
                    setNaming(null)
                    setCapturing({ kind: 'new', template })
                }}
            />
            {capturing && (
                <CaptureAgentsDialog
                    open
                    onOpenChange={open => !open && setCapturing(null)}
                    actions={captureActions(capturing, count => track('org_template_captured', { coworker_count: count, is_recapture: capturing.kind === 'again' }))}
                    onCaptured={captured}
                />
            )}
        </>
    )
}
