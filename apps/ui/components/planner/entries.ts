import type { Tables } from '@/app/api/database.types'

export type Entry = Tables<'planner_entries'>
export type Fields = Pick<Entry, 'title' | 'body' | 'day' | 'done' | 'assignee_id'>
export type PlannerView = 'tasks' | 'notes' | 'calendar'

export type Draft = { original: Entry | null; fields: Fields }

export function draftFor(original: Entry | null, day: string | null = null): Draft {
    const fields = original
        ? { title: original.title, body: original.body, day: original.day, done: original.done, assignee_id: original.assignee_id }
        : { title: '', body: '', day, done: false, assignee_id: null }
    return { original, fields }
}

export function hasChanges({ original, fields }: Draft, day: string | null = null) {
    const initial = draftFor(original, day).fields
    return fields.title !== initial.title || fields.body !== initial.body || fields.day !== initial.day || fields.assignee_id !== initial.assignee_id
}

export const groups = ['overdue', 'today', 'upcoming', 'unscheduled', 'completed'] as const

export function taskGroup(task: Entry, today: string): (typeof groups)[number] {
    if (task.done) return 'completed'
    if (!task.day) return 'unscheduled'
    if (task.day === today) return 'today'
    return task.day < today ? 'overdue' : 'upcoming'
}

// A day belongs to the calendar, not to a moment in UTC.
export function plannerDay(date: Date) {
    return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function entriesFor(entries: Entry[], view: PlannerView, day: string, search: string, locale: string) {
    const query = search.trim().toLocaleLowerCase(locale)
    return entries
        .filter(entry => {
            if (view === 'calendar') return entry.day === day
            if (entry.kind !== (view === 'tasks' ? 'task' : 'note')) return false
            return !query || [entry.title, entry.body].some(text => text.toLocaleLowerCase(locale).includes(query))
        })
        .sort((a, b) => {
            if (a.done !== b.done) return a.done ? 1 : -1
            if (view === 'tasks' && a.day !== b.day) {
                if (!a.day) return 1
                if (!b.day) return -1
                return a.day.localeCompare(b.day)
            }
            return b.updated_at.localeCompare(a.updated_at)
        })
}
