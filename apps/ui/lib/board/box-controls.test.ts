import type { Container, Tile } from '@rerun/ui/iso-grid'
import { DEFAULT_ROLE_PERMISSIONS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { BOX_MANAGE_ACTION_REASON, type BoxViewer } from './box-access'
import { boxContainerFor, boxTileFor, emptyBoardOffersBox, placementNeedsBoxFirst } from './box-controls'

const box: Container = { id: 'b', label: 'Sales', color: '#fff', col_start: 0, row_start: 0, col_end: 7, row_end: 7 }
const ALL = { arrange: true, create: true }
const NONE = { arrange: false, create: false }
const ADMIN: BoxViewer = { userId: 'a', role: 'admin', boxScope: 'all' }
const MEMBER: BoxViewer = { userId: 'm', role: 'member', boxScope: 'all' }
const MANAGER: BoxViewer = { ...MEMBER, permissions: new Set(DEFAULT_ROLE_PERMISSIONS.manager) }
const tile: Tile = { id: 't', position: { col: 1, row: 1 }, containerId: 'b', style: { color: '#fff', label: 'Scout' }, draggable: true }

describe('boxContainerFor', () => {
    it('leaves a managed Box as it is', () => {
        expect(boxContainerFor({ ...box, cta: 'Recruit' }, ALL)).toEqual({ ...box, cta: 'Recruit' })
    })

    it('closes a used Box to resizing, moving and drops, and its recruit pill says why', () => {
        expect(boxContainerFor({ ...box, cta: 'Recruit', ctaExamples: ['An SDR'] }, NONE)).toEqual({ ...box, readOnly: true, cta: BOX_MANAGE_ACTION_REASON, ctaDisabled: true, ctaExamples: ['An SDR'] })
    })

    it('keeps the Box open but closes its pill to a role that may arrange it without creating in it', () => {
        expect(boxContainerFor({ ...box, cta: 'Recruit' }, { arrange: true, create: false }, 'No')).toEqual({ ...box, cta: 'No', ctaDisabled: true })
        expect(boxContainerFor({ ...box, cta: 'Recruit' }, { arrange: false, create: true })).toEqual({ ...box, cta: 'Recruit' })
    })

    it('adds no pill to a used Box that had none', () => {
        expect(boxContainerFor(box, NONE)).toEqual({ ...box, readOnly: true })
    })
})

describe('boxTileFor', () => {
    it('holds a coworker of a used Box in place', () => {
        expect(boxTileFor(tile, false).draggable).toBe(false)
        expect(boxTileFor(tile, true).draggable).toBe(true)
    })
})

describe('emptyBoardOffersBox', () => {
    it('offers a member with no Box open to them a Box of their own', () => {
        expect(emptyBoardOffersBox(MEMBER, 0)).toBe(true)
    })

    it('keeps the workspace onboarding for an admin, and the board for anyone who sees a Box', () => {
        expect(emptyBoardOffersBox(ADMIN, 0)).toBe(false)
        expect(emptyBoardOffersBox(MANAGER, 0)).toBe(false)
        expect(emptyBoardOffersBox(MEMBER, 2)).toBe(false)
        expect(emptyBoardOffersBox({ ...MEMBER, role: null }, 0)).toBe(false)
    })
})

describe('placementNeedsBoxFirst', () => {
    it('asks a member who manages no Box to name one before the coworker lands', () => {
        expect(placementNeedsBoxFirst({ placing: true, viewer: MEMBER, creatableSpaceCount: 0 })).toBe(true)
    })

    it('lets the placement go on when there is a Box to land in, or for an admin', () => {
        expect(placementNeedsBoxFirst({ placing: true, viewer: MEMBER, creatableSpaceCount: 1 })).toBe(false)
        expect(placementNeedsBoxFirst({ placing: true, viewer: ADMIN, creatableSpaceCount: 0 })).toBe(false)
        expect(placementNeedsBoxFirst({ placing: false, viewer: MEMBER, creatableSpaceCount: 0 })).toBe(false)
    })
})
