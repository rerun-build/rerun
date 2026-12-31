'use client'

import { MemberAvatar } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'

import { PanelRow } from '@/components/ui/panel-row'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { UserIcon } from '@/lib/icons'

export type ApproverMember = { id: string; name: string; photo?: string | null; owner?: boolean }

// `null`: whoever is in the chat with the coworker answers its approvals.
export type ApproverChoice = string | null

type ApproverSettingProps = {
    members: ApproverMember[]
    value: ApproverChoice
    // The approver the coworker has, by the name it was saved under: shown even once they no longer
    // reach it, so the menu says what the engine holds and can clear it.
    stored?: { id: string; name: string } | null
    onChange: (value: ApproverChoice) => void
    disabledReason?: string
}

const IN_CHAT = 'in-chat'

// Who answers the approval cards of a coworker: the person chatting with it, or one member.
export function ApproverSetting({ members, value, stored, onChange, disabledReason }: ApproverSettingProps) {
    const t = useTranslations('agent.agentPanelTools.approver')
    const departed = stored && stored.id === value && !members.some(member => member.id === stored.id) ? stored : null
    const options: ApproverMember[] = departed ? [...members, { id: departed.id, name: departed.name }] : members
    const selected = value && options.some(member => member.id === value) ? value : IN_CHAT
    return (
        <PanelRow
            title={t('label')}
            actions={
                <TooltipDisabledReason reason={disabledReason}>
                    <Select value={selected} onValueChange={next => onChange(next === IN_CHAT ? null : next)} disabled={!!disabledReason}>
                        <SelectTrigger size="sm" className="max-w-52" aria-label={t('label')}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={IN_CHAT}>
                                <span className="flex items-center gap-2">
                                    <span className="flex size-[18px] items-center justify-center rounded-full bg-muted text-muted-foreground">
                                        <UserIcon className="size-3" />
                                    </span>
                                    {t('inChat')}
                                </span>
                            </SelectItem>
                            <SelectSeparator />
                            {options.map(member => (
                                <SelectItem key={member.id} value={member.id}>
                                    <span className="flex min-w-0 items-center gap-2">
                                        <MemberAvatar name={member.name} photo={member.photo} size={18} />
                                        <span className="truncate">{member.name}</span>
                                        {member.owner && <span className="shrink-0 text-xs text-muted-foreground">{t('owner')}</span>}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </TooltipDisabledReason>
            }
        />
    )
}
