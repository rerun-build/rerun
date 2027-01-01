// @vitest-environment happy-dom
import { WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { rememberWantedWorkspaces, wantedWorkspaces } from './wanted-workspaces'

describe('the workspaces picked on the site', () => {
    beforeEach(() => sessionStorage.clear())

    it('are read back by the payment, within what is sold online', () => {
        expect(wantedWorkspaces()).toBeNull()
        rememberWantedWorkspaces(12)
        expect(wantedWorkspaces()).toBe(12)
        rememberWantedWorkspaces(1)
        expect(wantedWorkspaces()).toBe(WHITE_LABEL_MIN_WORKSPACES)
        rememberWantedWorkspaces(100_000)
        expect(wantedWorkspaces()).toBe(WHITE_LABEL_SELF_SERVE_MAX)
    })

    it('are nothing when the browser kept something else', () => {
        sessionStorage.setItem('rerun:white-label-workspaces', 'many')
        expect(wantedWorkspaces()).toBeNull()
    })

    it('never stop a browser that refuses to store', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } })
        expect(() => rememberWantedWorkspaces(12)).not.toThrow()
        expect(wantedWorkspaces()).toBeNull()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })
})
