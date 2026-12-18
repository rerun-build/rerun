import { listMemberProfilesAction } from '@/app/api/_actions/members.actions'
import { Combobox } from '@/components/ui/combobox'
import { Field } from '@/components/ui/field'
import { FilterSelect } from '@/components/ui/filter-select'
import { ReadError } from '@/components/ui/read-error'
import { useActionRead } from '@/hooks/useActionRead'
import { UserRoundIcon } from '@/lib/icons'
import { useSession } from '@/supabase/session/SessionProvider'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'
import { CardAvatar } from '@rerun/ui/chat'
import { useLocale, useTranslations } from 'next-intl'
import { useMemo } from 'react'

export const UNASSIGNED = 'unassigned'
const asIs = (path: string) => path

export function useAssignees() {
    const { workspace, user } = useSession()
    const id = workspace?.id
    const t = useTranslations('workspace.planner')
    const members = useTranslations('dialogs.members')
    const locale = useLocale()
    const { data, loading, retry, error } = useActionRead(id ? String(id) : null, listMemberProfilesAction)
    useRealtimeSubscription('workspace_members', {
        channelId: 'planner-members-' + id,
        filter: id ? { column: 'workspace_id', value: id } : undefined,
        enabled: !!id,
        onInsert: retry,
        onDelete: row => { if (row.workspace_id === id) retry() },
        onResync: retry,
    })

    const options = useMemo(() => {
        // The directory also includes organization signatures. Only real members have a role.
        const people = (data ?? []).filter(member => member.role).map(member => {
            const self = member.id === user?.id
            const name = member.name || (self ? members('you') : members('fallbackLabel'))
            return {
                value: member.id,
                shortLabel: self ? members('you') : name,
                label: self && member.name ? name + ' (' + members('you') + ')' : name,
                icon: <CardAvatar src={member.avatarUrl} name={name} fileUrl={asIs} className="size-5" />,
            }
        })
        people.sort((a, b) => Number(b.value === user?.id) - Number(a.value === user?.id) || a.label.localeCompare(b.label, locale))
        return [...people, { value: UNASSIGNED, label: t('unassigned'), shortLabel: t('unassigned'), icon: <UserRoundIcon className="size-4 text-muted-foreground" /> }]
    }, [data, user?.id, locale, members, t])
    const byId = useMemo(() => new Map(options.map(option => [option.value, option])), [options])
    return { options, byId, loading, retry, error }
}

export type Assignees = ReturnType<typeof useAssignees>

export function AssigneeFilter({ team, values, onChange }: { team: Assignees; values: string[]; onChange: (values: string[]) => void }) {
    const t = useTranslations('workspace.planner')
    return <FilterSelect label={t('assignee')} options={team.options} values={values} onChange={onChange} loading={team.loading} className="max-w-[55%] [&>span]:min-w-0" />
}

export function AssigneeField({ team, value, disabled, onChange }: {
    team: Assignees
    value: string | null
    disabled: boolean
    onChange: (id: string | null) => void
}) {
    const t = useTranslations('workspace.planner')
    const members = useTranslations('dialogs.members')
    const options = team.options.map(({ value, label, icon }) => ({ value, label, leading: icon }))
    return (
        <Field label={t('assignee')} optional>
            <div role="group" aria-label={t('assignee')}>
                {team.error ? <ReadError error={team.error} onRetry={team.retry} /> : (
                    <Combobox
                        className="min-h-10"
                        groups={[{ id: 'members', options }]}
                        value={value ?? UNASSIGNED}
                        disabled={disabled || team.loading}
                        placeholder={members('unknownUser')}
                        onChange={id => onChange(id === UNASSIGNED ? null : id)}
                    />
                )}
            </div>
        </Field>
    )
}
