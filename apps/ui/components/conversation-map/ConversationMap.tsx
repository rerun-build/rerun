'use client'

import { useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { sourcesOfThreadOrigin } from '@rerun/contracts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonRows } from '@/components/ui/skeleton'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { useActionRead } from '@/hooks/useActionRead'
import { ArrowRightIcon, Link2, SearchIcon, Share2Icon, SlidersHorizontalIcon, XIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { createClient } from '@/supabase/client'
import { useSession } from '@/supabase/session/SessionProvider'
import { selectMany } from '@/supabase/supabase-helpers'
import { GraphView } from './GraphView'
import type { Appearance } from './paint'
import { graphOf, readConnections, toggleConnection, type MapCoworker, type MapThread } from './graph'

type Props = { onOpen: (agentId: string, thread: { sessionId: string; title: string }) => void }
const LIMIT = 350
const palette = ['light-dark(#6751bc,#a697ef)', 'light-dark(#057662,#63cbb4)', 'light-dark(#266bc2,#79aef4)', 'light-dark(#a15f18,#efb378)', 'light-dark(#b24375,#ea8caa)', 'light-dark(#628235,#a9ce7a)']

// One bounded read through the same client and row policies as the board. Only coworkers
// in the current workspace are passed in. No chat bodies, private foreman or scheduled runs.
async function recent(agentIds: string[]) {
    if (!agentIds.length) return []
    const { data, error } = await selectMany(createClient(), 'sessions', ['id', 'title', 'agent_id', 'origin_agent_id'] as const, { agent_id: agentIds, archived_at: { isNull: true }, kind: 'thread', source: [...sourcesOfThreadOrigin('chat'), ...sourcesOfThreadOrigin('coworker')] }, { column: 'updated_at', ascending: false }, LIMIT + 1)
    if (error) throw error
    return data ?? []
}

export default function ConversationMap({ onOpen }: Props) {
    const t = useTranslations('workspace.map')
    const ui = useTranslations('ui')
    const chats = useTranslations('agent.agentChatsList')
    const { user, workspace } = useSession()
    const { access } = useWorkspaceAccess()
    const boardAgents = useBoardStore(s => s.agents)
    const setPage = useBoardStore(s => s.setWorkspacePage)
    // Status changes must not reshuffle a graph while someone is reading it.
    const signature = JSON.stringify(boardAgents.filter(a => access === 'live' && !a.disabledAt && a.workspaceId === workspace?.id).map(({ id, name, spaceId }) => ({ id, name, spaceId })))
    const agents: MapCoworker[] = useMemo(() => JSON.parse(signature), [signature])
    const ids = agents.map(a => a.id).sort()
    const key = 'rerun:map:' + workspace?.id + ':' + user?.id
    const read = useActionRead(user && workspace ? key + ':' + ids.join(',') : null, () => recent(ids))
    const [query, setQuery] = useState('')
    const [appearance, setAppearance] = useState<Appearance>({ size: 100, opacity: 100, labels: 100 })
    return (
        <section className="flex min-h-0 min-w-0 flex-1 flex-col [color-scheme:light] dark:[color-scheme:dark]" aria-label={t('title')}>
            <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
                <Share2Icon className="size-4 shrink-0" />
                <h2 className="truncate text-sm font-semibold">{t('title')}</h2>
                {read.data && read.data.length > LIMIT && <span className="truncate text-xs text-muted-foreground">{t('recent', { count: LIMIT })}</span>}
                <div className="relative ms-auto w-1/3 max-w-60">
                    <SearchIcon className="pointer-events-none absolute start-2.5 top-1/2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input type="search" className="h-7 ps-8 text-xs" value={query} onChange={event => setQuery(event.target.value)} placeholder={chats('search')} aria-label={chats('search')} />
                </div>
                <Popover>
                    <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t('appearance')} title={t('appearance')}>
                            <SlidersHorizontalIcon className="size-4" />
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-60 space-y-3 p-4" aria-label={t('appearance')}>
                        {(['size', 'opacity', 'labels'] as const).map(option => (
                            <label key={option} className="flex flex-col gap-2 text-xs">
                                <span className="flex items-center justify-between">
                                    {t(option)}
                                    <span className="text-muted-foreground tabular-nums">{appearance[option]}%</span>
                                </span>
                                <input type="range" className="h-3 cursor-pointer accent-foreground" min={option === 'size' ? 50 : 0} max={option === 'size' ? 150 : 200} step={5} aria-label={t(option)} value={appearance[option]} onChange={e => setAppearance({ ...appearance, [option]: e.target.valueAsNumber })} />
                            </label>
                        ))}
                    </PopoverContent>
                </Popover>
                <Button variant="ghost" size="icon-sm" aria-label={ui('close')} onClick={() => setPage(null)}>
                    <XIcon className="size-4" />
                </Button>
            </div>
            {read.error ? <ReadError error={read.error} onRetry={read.retry} className="m-4 w-auto" /> : !read.data ? <SkeletonRows className="flex-1 p-4" /> : !read.data.length ? <p className="m-auto text-sm text-muted-foreground">{chats('emptyChats')}</p> : <MapBody appearance={appearance} key={key} storageKey={key} agents={agents} threads={read.data} query={query} onOpen={onOpen} />}
        </section>
    )
}

function MapBody({ appearance, agents, threads, query, storageKey, onOpen }: Props & { appearance: Appearance; agents: MapCoworker[]; threads: MapThread[]; query: string; storageKey: string }) {
    const t = useTranslations('workspace.map')
    const ui = useTranslations('ui')
    const chats = useTranslations('agent.agentChatsList')
    const untitled = useTranslations('agent.resumeChat')('untitled')
    const locale = useLocale()
    const spaces = useBoardStore(s => s.spaces)
    const [links, setLinks] = useState(() => readConnections(storageKey))
    const [selection, setSelection] = useState<{ id: string; query: string } | null>(null)
    const [box, setBox] = useState<string | null>(null)
    const [linking, setLinking] = useState(false)
    const [failed, setFailed] = useState(false)
    const graph = useMemo(
        () =>
            graphOf(
                agents,
                threads.slice(0, LIMIT).map(s => ({ ...s, title: s.title.trim() || untitled })),
                links
            ),
        [agents, threads, links, untitled]
    )
    const groups = useMemo(() => {
        const present = new Set(graph.nodes.map(n => n.box))
        return spaces.filter(space => present.has(space.id))
    }, [graph, spaces])
    const colors = useMemo(() => new Map(groups.map((s, i) => [s.id, palette[i % palette.length]])), [groups])
    const needle = query.trim().toLocaleLowerCase(locale)
    const matches = useMemo(() => {
        if (!box && !needle) return null
        const names = new Set(agents.filter(a => a.name.toLocaleLowerCase(locale).includes(needle)).map(a => a.id))
        return new Set(graph.nodes.filter(n => (!box || box === n.box) && (names.has(n.agentId) || n.title.toLocaleLowerCase(locale).includes(needle))).map(n => n.id))
    }, [agents, graph, box, needle, locale])
    const selected = linking || selection?.query === query ? selection?.id : null
    const current = graph.nodes.find(n => n.id === selected)
    const owner = agents.find(a => a.id === current?.agentId)
    function choose(id: string | null) {
        const next = graph.nodes.find(n => n.id === id)
        if (linking && next && !next.sessionId) return
        setFailed(false)
        if (linking && current?.sessionId && next?.sessionId && next !== current) {
            const changed = toggleConnection(links, current.sessionId, next.sessionId)
            try {
                localStorage.setItem(storageKey, JSON.stringify(changed))
                setLinks(changed)
            } catch {
                setFailed(true)
            }
        } else setSelection(id && id !== selected ? { id, query } : null)
        setLinking(false)
    }
    return (
        <div
            className="relative flex min-h-0 flex-1 flex-col"
            onKeyDown={e => {
                if (e.key === 'Escape') {
                    if (linking) setLinking(false)
                    else choose(null)
                }
            }}
        >
            <div className="pointer-events-none absolute inset-x-4 top-3 z-10 flex items-center gap-1 overflow-x-auto">
                {groups.map(space => (
                    <button
                        key={space.id}
                        type="button"
                        aria-pressed={space.id === box}
                        className="pointer-events-auto flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-background/90 px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
                        onClick={() => {
                            if (!linking) choose(null)
                            setBox(box === space.id ? null : space.id)
                        }}
                    >
                        <span className="size-2 rounded-full" style={{ background: colors.get(space.id) }} />
                        {space.name}
                    </button>
                ))}
            </div>
            <GraphView linking={linking} appearance={appearance} graph={graph} colors={colors} title={t('title')} selected={current?.id} matches={matches} onSelect={choose} />
            {matches?.size === 0 && (
                <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center bg-background/80 text-sm text-muted-foreground">
                    {chats('noMatch')}
                </div>
            )}
            {current && owner && (
                <div className="absolute start-3 bottom-3 flex max-w-[calc(100%-8.5rem)] flex-wrap items-center gap-2 rounded-xl border bg-popover px-3 py-2 text-popover-foreground shadow-sm">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: colors.get(current.box) }} />
                    <div className="min-w-24 flex-1">
                        <p className="max-w-80 truncate text-sm font-medium" title={current.title}>
                            {current.title}
                        </p>
                        <p className="text-xs text-muted-foreground">{failed ? t('saveFailed') : linking ? t('pick') : current.sessionId ? owner.name : groups.find(s => s.id === current.box)?.name}</p>
                    </div>
                    {current.sessionId && (
                        <>
                            <Button
                                variant={linking ? 'secondary' : 'ghost'}
                                size="icon-sm"
                                title={t('link')}
                                aria-label={t('link')}
                                aria-pressed={linking}
                                onClick={() => {
                                    setFailed(false)
                                    setLinking(!linking)
                                }}
                            >
                                <Link2 className="size-4" />
                            </Button>
                            {!linking && (
                                <Button size="sm" onClick={() => onOpen(owner.id, { sessionId: current.sessionId!, title: current.title })}>
                                    {t('open')}
                                    <ArrowRightIcon className="size-3.5" />
                                </Button>
                            )}
                        </>
                    )}
                    <Button variant="ghost" size="icon-sm" aria-label={ui('close')} onClick={() => choose(null)}>
                        <XIcon className="size-4" />
                    </Button>
                </div>
            )}
        </div>
    )
}
