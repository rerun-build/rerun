import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import { ArrowLeftIcon, CalendarIcon, FileTextIcon, PencilIcon, FilePlusIcon, Trash2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { formatDate, formatNumber, fullDateTime, longDate, timeAgo } from '@rerun/i18n/format'
import { Markdown } from '@rerun/ui/markdown'
import dynamic from 'next/dynamic'
import { useLocale, useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { ConfirmEntry, PlannerFailure, SearchEntries } from './PlannerControls'
import { draftFor, entriesFor, hasChanges, type Draft, type Entry, type Fields } from './entries'
import type { Planner } from './usePlanner'
import type { Notebook } from './useWorkspacePage'

const RichTextEditor = dynamic(() => import('@rerun/ui/rich-text-editor').then(module => module.RichTextEditor), { ssr: false })

type Target = { selected: string | null; draft: Draft | null }
type Props = { entries: Entry[]; planner: Planner; notebook: Notebook; onDay: (day: string) => void }

function NoteEditor({ notebook, onSave, onCancel, pending }: {
    notebook: Notebook
    onSave: (draft: Draft) => void
    onCancel: () => void
    pending: boolean
}) {
    const t = useTranslations('workspace.planner')
    const common = useTranslations('common')
    const editor = useTranslations('files.editor')
    const locale = useLocale()
    const draft = useStore(notebook, state => state.draft)
    if (!draft) return null
    function onChange(changes: Partial<Fields>) {
        notebook.setState(({ draft }) => draft ? { draft: { ...draft, fields: { ...draft.fields, ...changes } } } : {})
    }
    const { fields } = draft
    const dirty = hasChanges(draft)
    const tooLong = fields.body.length > 20000
    return (
        <form
            className="flex min-h-full flex-col gap-3"
            onSubmit={event => { event.preventDefault(); onSave(draft) }}
            onKeyDown={event => {
                if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                    event.preventDefault()
                    event.currentTarget.requestSubmit()
                }
            }}
        >
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-end gap-2 bg-background py-2">
                {dirty && <span className="me-auto text-xs text-muted-foreground">{editor('unsaved')}</span>}
                <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>{common('cancel')}</Button>
                <Button type="submit" size="sm" disabled={pending || !dirty || !fields.title.trim() || tooLong}>{common('save')}</Button>
            </div>
            <fieldset disabled={pending} inert={pending} className="flex min-w-0 flex-1 flex-col gap-4">
                <div className="grid gap-4 @4xl/page:grid-cols-[minmax(0,1fr)_12rem]">
                    <Input
                        autoFocus id="note-title" label={t('name')} required maxLength={200} value={fields.title}
                        onChange={event => onChange({ title: event.target.value })}
                    />
                    <Input
                        id="note-day" type="date" label={t('date')} optional className="dark:scheme-dark"
                        min="0001-01-01" max="9999-12-31" value={fields.day ?? ''}
                        onChange={event => onChange({ day: event.target.value || null })}
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <RichTextEditor id="note-body" value={fields.body} onChange={body => onChange({ body })} placeholder={t('details')} contentClassName="min-h-72 @4xl/page:min-h-[50dvh]" />
                    <p className={cn('mt-2 text-end text-xs tabular-nums text-muted-foreground', tooLong && 'text-destructive')}>
                        {formatNumber(fields.body.length, locale)} / {formatNumber(20000, locale)}
                    </p>
                </div>
            </fieldset>
        </form>
    )
}

export function Notes({ entries, planner, notebook, onDay }: Props) {
    const locale = useLocale()
    const t = useTranslations('workspace.planner')
    const actions = useTranslations('files.actions')
    const remove = useTranslations('dialogs.confirm')
    const [search, setSearch] = useState('')
    const selected = useStore(notebook, state => state.selected)
    // Subscribe to the original only. Typing belongs to the editor, not to every row of the list.
    const original = useStore(notebook, state => state.draft?.original)
    const editing = original !== undefined
    const [confirm, setConfirm] = useState<{ remove: Entry } | { target: Target } | null>(null)
    const { pending, commit, clearFailure } = planner
    const notes = useMemo(() => entriesFor(entries, 'notes', '', search, locale), [entries, search, locale])
    const active = notes.find(note => note.id === selected)
    const note = editing ? original : active ?? notes[0]
    const detailOpen = editing || !!active

    function go(target: Target) {
        const { draft } = notebook.getState()
        if (draft && hasChanges(draft)) {
            setConfirm({ target })
            return
        }
        clearFailure()
        notebook.setState(target)
    }

    async function save(draft: Draft) {
        if (pending || !hasChanges(draft) || draft.fields.body.length > 20000) return
        const fields = { ...draft.fields, title: draft.fields.title.trim() }
        if (!fields.title) return
        const id = await commit(draft.original ? { action: 'update', entry: draft.original, fields } : { action: 'create', kind: 'note', fields })
        if (id && notebook.getState().draft === draft) {
            setSearch('')
            notebook.setState({ draft: null, selected: id })
        }
    }

    async function confirmChange() {
        if (!confirm) return
        if ('remove' in confirm) {
            if (await commit({ action: 'delete', entry: confirm.remove })) notebook.setState({ selected: null })
        } else {
            clearFailure()
            notebook.setState(confirm.target)
        }
        setConfirm(null)
    }

    return (
        <>
            <PlannerFailure failure={planner.failure} />
            <div className="flex min-h-0 flex-1">
                <section className={cn('flex min-w-0 flex-1 flex-col @2xl/page:flex @2xl/page:w-60 @2xl/page:flex-none @2xl/page:border-e @2xl/page:bg-muted/15 @4xl/page:w-68', detailOpen && 'hidden')}>
                    <div className="flex items-center gap-2 p-3">
                        <div className="min-w-0 flex-1">
                            <SearchEntries label={t('searchNotes')} value={search} onChange={setSearch} />
                        </div>
                        <TooltipLabeled label={t('newNote')}>
                            <Button size="icon" aria-label={t('newNote')} onClick={() => go({ selected: null, draft: draftFor(null) })} disabled={pending}>
                                <FilePlusIcon className="size-4" />
                            </Button>
                        </TooltipLabeled>
                    </div>
                    <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
                        {notes.map(entry => (
                            <li key={entry.id}>
                                <button
                                    type="button"
                                    aria-current={note?.id === entry.id || undefined}
                                    className="w-full rounded-lg px-2.5 py-2.5 text-start transition-colors hover:bg-accent/60 aria-current:bg-accent"
                                    disabled={pending}
                                    onClick={() => go({ selected: entry.id, draft: null })}
                                >
                                    <span className="flex items-center gap-2">
                                        {entry.day && <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{entry.title}</span>
                                        <time className="shrink-0 text-[11px] text-muted-foreground" dateTime={entry.updated_at}>{formatDate(entry.updated_at, locale, { month: 'short', day: 'numeric' })}</time>
                                    </span>
                                    {entry.body && <span className="mt-1 block truncate text-xs text-muted-foreground">{entry.body.slice(0, 150).replace(/[#*_>`]/g, '')}</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                    {!notes.length && <EmptyState icon={FileTextIcon} title={search.trim() ? t('noResults') : t('emptyNotes')} className="flex-1 @2xl/page:hidden" />}
                </section>
                <section className={cn('min-w-0 flex-1 overflow-y-auto @2xl/page:block', !detailOpen && 'hidden')} key={editing ? 'editor' : note?.id}>
                    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-5 py-4 @3xl/page:px-7 @4xl/page:px-9 @4xl/page:py-6">
                        <Button variant="ghost" size="sm" className="mb-4 self-start @2xl/page:hidden" disabled={pending} onClick={() => go({ selected: null, draft: null })}>
                            <ArrowLeftIcon className="size-4" />{t('notes')}
                        </Button>
                        {editing ? (
                            <NoteEditor
                                notebook={notebook}
                                pending={pending}
                                onCancel={() => go({ selected: original?.id ?? null, draft: null })}
                                onSave={draft => void save(draft)}
                            />
                        ) : note ? (
                            <article className="min-w-0">
                                <div className="flex items-start gap-1.5">
                                    <h2 className="min-w-0 flex-1 text-xl font-semibold tracking-tight wrap-anywhere @4xl/page:text-2xl">{note.title}</h2>
                                    <Button size="sm" variant="outline" disabled={pending} onClick={() => go({ selected: note.id, draft: draftFor(note) })}>
                                        <PencilIcon className="size-3.5" />{actions('edit')}
                                    </Button>
                                    <Button size="icon-sm" variant="ghost" aria-label={remove('confirm')} disabled={pending} onClick={() => setConfirm({ remove: note })}>
                                        <Trash2Icon className="size-3.5 text-muted-foreground" />
                                    </Button>
                                </div>
                                <div className="mt-2 mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 border-b pb-4 text-xs text-muted-foreground">
                                    {note.day && (
                                        <button type="button" title={t('calendar')} onClick={() => note.day && onDay(note.day)} className="flex items-center gap-1.5 rounded transition-colors hover:text-foreground hover:underline">
                                            <CalendarIcon className="size-3.5" />
                                            <time dateTime={note.day}>{longDate(note.day + 'T12:00', locale)}</time>
                                        </button>
                                    )}
                                    <span>{t('edited')} <time dateTime={note.updated_at} title={fullDateTime(note.updated_at, locale)}>{timeAgo(note.updated_at, locale)}</time></span>
                                </div>
                                <Markdown content={note.body} className="max-w-prose text-sm wrap-anywhere text-foreground/90 [&_table]:block [&_table]:overflow-auto" />
                            </article>
                        ) : (
                            <EmptyState icon={FileTextIcon} title={search.trim() ? t('noResults') : t('emptyNotes')} className="flex-1" />
                        )}
                    </div>
                </section>
            </div>
            <ConfirmEntry
                action={confirm ? 'remove' in confirm ? 'delete' : 'discard' : null}
                name={confirm && 'remove' in confirm ? confirm.remove.title : notebook.getState().draft?.fields.title || t('note')}
                pending={pending}
                onCancel={() => setConfirm(null)}
                onConfirm={() => void confirmChange()}
            />
        </>
    )
}
