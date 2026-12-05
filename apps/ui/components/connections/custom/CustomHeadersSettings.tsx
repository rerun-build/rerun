'use client'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Field } from '@/components/ui/field'
import { PairRows, type Pair } from '@/components/ui/pair-rows'
import { customHeaderKey, customHeadersProblem } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

type KeysChange = { set?: Record<string, string>; remove?: string[] }

type CustomHeadersSettingsProps = {
    id: string
    // The names the machine holds; their values never come back.
    stored: string[]
    // Resolves with what went wrong, null once the machine kept the change.
    onKeys: (change: KeysChange) => Promise<string | null>
}

function storedRow(name: string, savedPlaceholder: string): Pair {
    return { name, value: '', nameLocked: true, valuePlaceholder: savedPlaceholder }
}

// The lines once the machine's list of names moved: a new line whose name is now stored is locked
// and emptied, a stored name gone takes its line with it, and a line being typed stays as it is.
function reconcileRows(rows: Pair[], stored: string[], savedPlaceholder: string): Pair[] {
    const storedNames = new Set(stored)
    const shown = new Set<string>()
    const kept: Pair[] = []
    for (const row of rows) {
        const name = row.name.trim()
        if (storedNames.has(name)) {
            if (!shown.has(name)) kept.push(row.nameLocked ? row : storedRow(name, savedPlaceholder))
            shown.add(name)
        } else if (!row.nameLocked) kept.push(row)
    }
    return [...kept, ...stored.filter(name => !shown.has(name)).map(name => storedRow(name, savedPlaceholder))]
}

// The headers already on file show their name and an empty value: typing one replaces the secret. A
// new line is saved once it has both a name and a value, even while another one is being saved.
export function CustomHeadersSettings({ id, stored, onKeys }: CustomHeadersSettingsProps) {
    const t = useTranslations('connections.custom.headers')
    const [rows, setRows] = useState<Pair[]>(() => stored.map(name => storedRow(name, t('saved'))))
    const [seenStored, setSeenStored] = useState(stored.join('\n'))
    const [error, setError] = useState<string | null>(null)
    const [removing, setRemoving] = useState<string | null>(null)
    const [saving, setSaving] = useState(0)

    if (seenStored !== stored.join('\n')) {
        setSeenStored(stored.join('\n'))
        setRows(current => reconcileRows(current, stored, t('saved')))
    }

    const save = async (change: KeysChange): Promise<boolean> => {
        setSaving(count => count + 1)
        const problem = await onKeys(change)
        setSaving(count => count - 1)
        setError(problem)
        return !problem
    }

    const commit = async (index: number) => {
        const row = rows[index]
        const name = row?.name.trim() ?? ''
        const value = row?.value.trim() ?? ''
        if (!row || !name || !value) return
        const others = rows.filter((other, i) => i !== index && other.name.trim()).map((other): [string, string] => [other.name.trim(), 'set'])
        const problem = customHeadersProblem([...others, [name, value]])
        if (problem) return setError(t('invalid', { name: problem.header }))
        if ((await save({ set: { [customHeaderKey(name)]: value } })) && row.nameLocked) setRows(current => current.map(entry => (entry.nameLocked && entry.name === name ? { ...entry, value: '' } : entry)))
    }

    const remove = (index: number) => {
        const row = rows[index]
        if (!row) return
        if (row.nameLocked) return setRemoving(row.name)
        setRows(current => current.filter((_, i) => i !== index))
    }

    const confirmRemove = async () => {
        if (!removing) return
        if (await save({ remove: [customHeaderKey(removing)] })) setRemoving(null)
    }

    return (
        <Field label={t('title')} helperText={t('helper')}>
            <div className="space-y-1.5">
                <PairRows
                    id={`custom-headers-${id}`}
                    pairs={rows}
                    nameLabel={t('name')}
                    valueLabel={t('value')}
                    namePlaceholder="CF-Access-Client-Id"
                    size="sm"
                    onChange={next => {
                        setError(null)
                        setRows(next)
                    }}
                    onBlurRow={index => void commit(index)}
                    onRemove={remove}
                    addLabel={rows.length > 0 ? t('addOne') : t('add')}
                    onAdd={() => setRows(current => [...current, { name: '', value: '' }])}
                />
                {error && <p className="text-[11px] break-words text-destructive">{error}</p>}
            </div>
            <ConfirmDialog
                open={removing !== null}
                onOpenChange={open => !open && setRemoving(null)}
                title={t('removeTitle', { name: removing ?? '' })}
                description={t('removeDescription')}
                confirmLabel={t('remove')}
                pending={saving > 0}
                onConfirm={event => {
                    event.preventDefault()
                    void confirmRemove()
                }}
            />
        </Field>
    )
}
