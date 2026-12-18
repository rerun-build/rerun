import { describe, expect, it } from 'vitest'
import { draftFor, entriesFor, hasChanges, plannerDay, taskGroup, type Entry } from './entries'

const day = '2028-02-29'
const task: Entry = { id: '1', assignee_id: null, workspace_id: 12, kind: 'task', title: 'Review', body: '', updated_at: '2028-02-12T11:00:00Z', done: false, day }
const note: Entry = { ...task, id: '2', kind: 'note', title: 'İzmir', body: 'Studio' }
const event: Entry = { ...task, id: '3', kind: 'event', title: 'Showcase' }

describe('the workspace planner', () => {
    it('puts each task into one group and moves completed tasks out of overdue', () => {
        expect(taskGroup({ ...task, day: '2028-02-28' }, day)).toBe('overdue')
        expect(taskGroup(task, day)).toBe('today')
        expect(taskGroup({ ...task, day: '2028-03-01' }, day)).toBe('upcoming')
        expect(taskGroup({ ...task, day: null }, day)).toBe('unscheduled')
        expect(taskGroup({ ...task, done: true }, '2028-03-01')).toBe('completed')
    })

    it('protects edits without treating a preselected day as a change', () => {
        expect(hasChanges(draftFor(null, day), day)).toBe(false)
        const draft = draftFor(note)
        expect(hasChanges(draft)).toBe(false)
        draft.fields.body = '## Updated'
        expect(hasChanges(draft)).toBe(true)
        expect(note.body).toBe('Studio')
        draft.fields.body = note.body
        draft.fields.day = null
        expect(hasChanges(draft)).toBe(true)
    })

    it('preserves the assignee in an edit and warns before discarding a reassignment', () => {
        const draft = draftFor({ ...task, assignee_id: 'teammate' })
        expect(draft.fields.assignee_id).toBe('teammate')
        expect(hasChanges(draft)).toBe(false)
        draft.fields.assignee_id = 'other'
        expect(hasChanges(draft)).toBe(true)
        draft.fields.assignee_id = null
        expect(hasChanges(draft)).toBe(true)
        expect(draftFor(null).fields.assignee_id).toBeNull()
    })

    it('keeps dates on the selected local day, including leap days', () => {
        expect(plannerDay(new Date(2028, 1, 29, 0, 1))).toBe(day)
        expect(plannerDay(new Date(2028, 1, 29, 23, 59))).toBe(day)
    })

    it('shows the same entries on the calendar without carrying over a list filter', () => {
        const unscheduled = { ...task, day: null }
        const tomorrow = { ...event, day: '2028-03-01' }
        expect(entriesFor([event, task, note, unscheduled, tomorrow], 'calendar', day, 'Review', 'en')).toEqual([event, task, note])
    })

    it('sorts open tasks by due date, then undated and completed tasks', () => {
        const done = { ...task, done: true }
        const later = { ...task, day: '2028-03-10' }
        const undated = { ...task, day: null }
        expect(entriesFor([note, done, later, undated, task], 'tasks', day, '', 'en')).toEqual([task, later, undated, done])
    })

    it('finds a note by its title or body in the reader’s language', () => {
        expect(entriesFor([note, task], 'notes', day, ' izmir ', 'tr')).toEqual([note])
        expect(entriesFor([note, task], 'notes', day, 'studio', 'en')).toEqual([note])
        expect(entriesFor([note, task], 'notes', day, 'review', 'en')).toEqual([])
    })
})
