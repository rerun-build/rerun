'use client'

import { EditableName } from '@/components/ui/editable-name'
import { PanelEditorBody, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { PanelSteps } from '@/components/ui/panel-steps'
import { AlignLeftIcon, BellIcon, FileTextIcon, PencilIcon, PowerIcon, Trash2Icon, UsersIcon } from '@/lib/icons'
import { markdownExcerpt } from '@rerun/contracts'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { DeleteButton, ReplyLengthMenu, RowChevron, RowEnd, useInstructionsEditor, useSettingsDetails, withoutHeadings } from './parts'
import type { AgentSettingsDetail, AgentSettingsProps } from './types'

// One line per setting, its value under its title. What does not fit on a line opens in place of the list,
// as a skill or a routine does in its own tab.
export function AgentSettingsRows(props: AgentSettingsProps) {
    const { notice, name, onRename, readOnlyReason, active, instructions, verbosity, access, accessError, notifications, remove, bar } = props
    const t = useTranslations('agent.agentPanelSettings')
    const [open, setOpen] = useState<AgentSettingsDetail | null>(null)
    const details = useSettingsDetails(props)
    const editor = useInstructionsEditor(instructions)
    const detail = open ? details[open] : undefined

    const detailRow = (id: AgentSettingsDetail) => {
        const entry = details[id]
        return entry && <PanelRow key={id} icon={entry.icon} title={entry.title} description={entry.value} onClick={entry.body ? () => setOpen(id) : undefined} actions={entry.body && <RowChevron />} />
    }

    const instructionsRow = () => {
        if (!instructions || !editor) return null
        const excerpt = markdownExcerpt(withoutHeadings(instructions.value), 90)
        // Nothing written and nothing this person may write: the row has nothing to open.
        const opens = !instructions.readOnlyReason || !!instructions.value.trim()
        return <PanelRow icon={FileTextIcon} title={editor.label} description={excerpt || (instructions.readOnlyReason ? undefined : t('rows.emptyInstructions'))} onClick={opens ? editor.open : undefined} actions={opens && <RowChevron />} />
    }

    // The Chief of Staff is shared with nobody: its notifications stand alone, without a group title.
    const sharesAccess = !!(access || details.links || details.variables)
    // Links and variables are read after the rest: the list grows to the row they add.
    const accessList = (
        <AnimatedSize className="shrink-0">
            <PanelList>
                {access && <PanelRow icon={UsersIcon} title={t('rows.people')} description={access.summary} onClick={access.onManage} actions={access.onManage && <RowChevron />} />}
                {detailRow('links')}
                {detailRow('variables')}
                <PanelRow icon={BellIcon} title={t('notifications.label')} description={notifications.value} onClick={notifications.onOpen} actions={<RowChevron />} />
            </PanelList>
        </AnimatedSize>
    )

    return (
        <PanelSteps stepKey={detail ? detail.id : 'list'} depth={detail ? 1 : 0}>
            {detail ? (
                <PanelEditorShell>
                    <PanelEditorHeader title={detail.title} onBack={() => setOpen(null)} />
                    <PanelEditorBody>
                        {detail.body}
                        {bar}
                    </PanelEditorBody>
                </PanelEditorShell>
            ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3">
                    {notice}
                    <PanelSection label={t('groups.identity')}>
                        <PanelList>
                            <PanelRow icon={PencilIcon} title={t('name')} description={readOnlyReason ? name : <EditableName name={name} onRename={onRename} label={t('name')} className="text-xs font-normal text-muted-foreground" inputClassName="mt-1 w-full" />} />
                            {active && <PanelToggle icon={PowerIcon} title={t('rows.active')} checked={active.on} disabled={active.busy} disabledReason={active.disabledReason} onCheckedChange={active.onChange} />}
                            {instructionsRow()}
                        </PanelList>
                    </PanelSection>

                    {(verbosity || details.routes || details.backups) && (
                        <PanelSection label={t('groups.answers')}>
                            <PanelList>
                                {verbosity && (
                                    <PanelRow
                                        icon={AlignLeftIcon}
                                        title={t('rows.replyLength')}
                                        actions={
                                            <RowEnd>
                                                <ReplyLengthMenu {...verbosity} readOnlyReason={readOnlyReason} />
                                            </RowEnd>
                                        }
                                    />
                                )}
                                {detailRow('routes')}
                                {detailRow('backups')}
                            </PanelList>
                        </PanelSection>
                    )}

                    {sharesAccess ? <PanelSection label={t('groups.access')}>{accessList}</PanelSection> : accessList}
                    {accessError}

                    {remove && (
                        <PanelRow
                            icon={Trash2Icon}
                            title={t('delete')}
                            actions={
                                <RowEnd>
                                    <DeleteButton remove={remove}>{t('deleteButton')}</DeleteButton>
                                </RowEnd>
                            }
                        />
                    )}
                    {bar}
                </div>
            )}
            {editor?.dialog}
        </PanelSteps>
    )
}
