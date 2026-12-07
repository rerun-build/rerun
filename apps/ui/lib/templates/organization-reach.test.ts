import { describe, expect, it } from 'vitest'

import { reachOfRow, reachToRow, templateReaches, type OrganizationReachRow, type TemplateViewer } from './organization-reach'

const AGENCY = 'org-agency'
const row = (reach: string | null, workspaceIds: number[] = [], organizationId: string | null = AGENCY): OrganizationReachRow => ({ organization_id: organizationId, organization_reach: reach, organization_workspace_ids: workspaceIds })
const client = (workspaceId: number, organizationId: string | null = AGENCY): TemplateViewer => ({ workspaceId, organizationId, organizationStaff: false })
const team = (workspaceId: number): TemplateViewer => ({ workspaceId, organizationId: AGENCY, organizationStaff: true })

describe('templateReaches', () => {
    it('lets a template of Rerun reach everyone', () => {
        expect(templateReaches(row(null, [], null), client(1, null))).toBe(true)
        expect(templateReaches(row(null, [], null), client(1))).toBe(true)
    })

    it('never lets a template of an organization out of it, not even to the team of another', () => {
        expect(templateReaches(row('all'), client(1, null))).toBe(false)
        expect(templateReaches(row('all'), { workspaceId: 1, organizationId: 'org-other', organizationStaff: true })).toBe(false)
    })

    it('keeps an internal template to the team', () => {
        expect(templateReaches(row('internal'), client(1))).toBe(false)
        expect(templateReaches(row('internal'), team(1))).toBe(true)
    })

    it('offers a template to every workspace of the organization, or to the chosen ones only', () => {
        expect(templateReaches(row('all'), client(1))).toBe(true)
        expect(templateReaches(row('chosen', [1, 2]), client(2))).toBe(true)
        expect(templateReaches(row('chosen', [1, 2]), client(3))).toBe(false)
        expect(templateReaches(row('chosen', [1, 2]), team(3))).toBe(true)
    })
})

describe('the reach as stored', () => {
    it('reads back what it wrote, without a list where none belongs and without twice the same workspace', () => {
        expect(reachToRow({ kind: 'chosen', workspaceIds: [4, 4, 7] })).toEqual({ organization_reach: 'chosen', organization_workspace_ids: [4, 7] })
        expect(reachToRow({ kind: 'all' })).toEqual({ organization_reach: 'all', organization_workspace_ids: [] })
        expect(reachOfRow(row('chosen', [4, 7]))).toEqual({ kind: 'chosen', workspaceIds: [4, 7] })
        expect(reachOfRow(row('internal', [4]))).toEqual({ kind: 'internal' })
    })

    it('drops a workspace deleted since, and keeps to the team once none is left', () => {
        expect(reachOfRow(row('chosen', [4, 7]), new Set([4]))).toEqual({ kind: 'chosen', workspaceIds: [4] })
        expect(reachOfRow(row('chosen', [7]), new Set([4]))).toEqual({ kind: 'internal' })
        expect(reachOfRow(row('all'), new Set())).toEqual({ kind: 'all' })
    })

    it('reads an unknown value as internal, the narrowest', () => {
        expect(reachOfRow(row('everyone'))).toEqual({ kind: 'internal' })
    })
})
