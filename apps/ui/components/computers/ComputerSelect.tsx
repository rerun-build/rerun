'use client'

import { useTranslations } from 'next-intl'

import { useMentionComputers } from '@/components/computers/useMentionComputers'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const WORKSPACE_MACHINE = 'workspace'

// Where something runs: the workspace's machine (null) or one of the computers linked to it, by id.
// A computer that was unlinked since still shows under its id, so the field says where it ran.
export function ComputerSelect({ value, onChange, helperText, disabled, hiddenWithoutComputers }: { value: string | null; onChange: (computerId: string | null) => void; helperText?: string; disabled?: boolean; hiddenWithoutComputers?: boolean }) {
    const t = useTranslations('computers.computerSelect')
    const { computers } = useMentionComputers()
    const unknownComputer = value && computers && !computers.some(computer => computer.id === value)
    if (hiddenWithoutComputers && !value && !computers?.length) return null

    return (
        <Field label={t('label')} helperText={helperText}>
            <Select value={value ?? WORKSPACE_MACHINE} onValueChange={next => onChange(next === WORKSPACE_MACHINE ? null : next)} disabled={disabled}>
                <SelectTrigger size="sm" className="w-full text-sm">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={WORKSPACE_MACHINE}>{t('workspaceMachine')}</SelectItem>
                    {(computers ?? []).map(computer => (
                        <SelectItem key={computer.id} value={computer.id}>
                            {t('linkedComputer', { name: computer.name })}
                        </SelectItem>
                    ))}
                    {unknownComputer && value && <SelectItem value={value}>{t('unlinkedComputer')}</SelectItem>}
                </SelectContent>
            </Select>
        </Field>
    )
}
