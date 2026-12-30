'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { VaultEntryView } from '@rerun/contracts'

import { editVaultMcpAction } from '@/app/api/_actions/vault.actions'
import { Group } from '@/components/connections/AiProvidersPanel'
import { CONNECTION_REVEAL_MS } from '@/components/services/ConnectionTestSteps'
import { Button } from '@/components/ui/button'
import type { Pair } from '@/components/ui/pair-rows'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { PencilIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { sameMcpHost } from '@/lib/vault/mcp-target'
import { EMPTY_HEADER, useVaultMcpTest, VaultMcpFields, whereOf, type VaultMcpForm } from './VaultMcpFields'

type EntryServer = VaultEntryView['mcpServers'][number]

const targetTextOf = (server: EntryServer) => server.url ?? [server.command, ...server.args].join(' ')

// The stored values are never shown again: each line keeps its name, locked since the value stored
// under it would not follow a new one, and its value stays as it is unless something is typed over it.
function formOfEntry(server: EntryServer, name: string): VaultMcpForm {
    const target = targetTextOf(server)
    const kept = (record: Record<string, string>) => Object.keys(record).map(key => ({ name: key, value: '', nameLocked: true }))
    const headers = kept(server.headers)
    return {
        name,
        target,
        headers: headers.length > 0 ? headers : [EMPTY_HEADER],
        env: kept(server.env),
        runsOn: server.runsOn ?? null,
        pasted: { text: target, url: server.url, transport: server.url ? (server.transport ?? 'http') : 'stdio', command: server.command, args: server.args },
    }
}

function VaultEditMcp({ entry, server, onDone, onCancel }: { entry: VaultEntryView; server: EntryServer; onDone: () => Promise<void>; onCancel: () => void }) {
    const t = useTranslations('vault.editMcp')
    const tTest = useTranslations('services.connectionTest')
    const errorText = useErrorText()
    const [form, setForm] = useState(() => formOfEntry(server, entry.name))
    const check = useVaultMcpTest()
    const update = (patch: Partial<VaultMcpForm>) => {
        check.clearVerdict()
        setForm(current => ({ ...current, ...patch }))
    }
    const ready = !!form.name.trim() && !!form.target.trim()
    // The transport read from the entry goes back only with its own address.
    const where = (() => {
        const target = whereOf(form)
        return 'url' in target && target.url === server.url && !server.transport ? { url: target.url } : target
    })()

    // The values stored were typed for the host of the entry: another one asks for them again.
    const moved = !sameMcpHost('url' in where ? where.url : undefined, server.url)
    const shown = (pairs: Pair[]) => pairs.map(pair => ({ ...pair, valuePlaceholder: pair.nameLocked && !moved ? t('unchanged') : undefined }))
    const awaitsValues = moved && [...form.headers, ...form.env].some(pair => pair.nameLocked && !pair.value)
    const blocked = !ready ? t('incomplete') : awaitsValues ? t('valuesAgain') : undefined

    const save = async () => {
        const input = { name: form.name.trim(), ...where, headers: form.headers, env: form.env, ...('command' in where ? { runsOn: form.runsOn ?? null } : {}) }
        if (!('url' in where)) {
            check.setPending(true)
            check.setError(null)
            const res = await editVaultMcpAction(entry.id, input)
            check.setPending(false)
            if (!res.ok) return check.setError(errorText(res))
            return onDone()
        }
        const result = await check.send(input, next => editVaultMcpAction(entry.id, next))
        if (!result || result.test?.outcome === 'outage') return
        if (result.test?.outcome === 'passed') return void setTimeout(() => void onDone(), CONNECTION_REVEAL_MS)
        await onDone()
    }

    return (
        <div className="space-y-4">
            <VaultMcpFields form={form} headers={shown(form.headers)} env={shown(form.env)} check={check} onName={name => setForm(current => ({ ...current, name }))} onTarget={target => update({ target })} onSecrets={update} onRunsOn={runsOn => update({ runsOn })} editableRows />
            {check.outage ? (
                <div className="flex justify-end">
                    <Button size="sm" onClick={() => void onDone()}>
                        {tTest('close')}
                    </Button>
                </div>
            ) : (
                !check.passed && (
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button size="sm" variant="ghost" disabled={check.pending} onClick={onCancel}>
                            {t('cancel')}
                        </Button>
                        <TooltipDisabledReason reason={blocked}>
                            <Button size="sm" loading={check.pending && !check.test} disabled={!!blocked || check.pending} onClick={() => void save()}>
                                {t('save')}
                            </Button>
                        </TooltipDisabledReason>
                    </div>
                )
            )}
        </div>
    )
}

// The server of a custom MCP entry: its address or command, and the way to change it in place.
export function VaultMcpServerGroup({ entry, editReason, onChanged }: { entry: VaultEntryView; editReason: string | undefined; onChanged: () => Promise<void> }) {
    const t = useTranslations('vault.editMcp')
    const [editing, setEditing] = useState(false)
    const [server] = entry.mcpServers
    if (entry.kind !== 'mcp' || entry.mcpServers.length !== 1) return null
    const target = targetTextOf(server)

    return (
        <Group title={t('title')}>
            {editing ? (
                <VaultEditMcp
                    entry={entry}
                    server={server}
                    onCancel={() => setEditing(false)}
                    onDone={async () => {
                        await onChanged()
                        setEditing(false)
                    }}
                />
            ) : (
                <div className={cn(PANEL_CARD, 'flex items-center gap-3 py-2 ps-4 pe-2')}>
                    <code className="min-w-0 flex-1 truncate font-mono text-xs" title={target}>
                        {target}
                    </code>
                    <TooltipDisabledReason reason={editReason} className="shrink-0">
                        <Button size="xs" variant="outline" disabled={!!editReason} onClick={() => setEditing(true)}>
                            <PencilIcon className="size-3.5" />
                            {t('edit')}
                        </Button>
                    </TooltipDisabledReason>
                </div>
            )}
        </Group>
    )
}
