import { fireEvent, render, screen } from '@testing-library/react-native'

import { BOX_MANAGE_REASON, ROLE_REASON, type ManageLock } from '@/auth/access'
import { isSwitchDisabled } from '@/test/switch'

import { APPS_TO_CONNECT, ROUTINES } from './__fixtures__/coworker-details'
import { CoworkerApps } from './CoworkerApps'
import { CoworkerRoutines } from './CoworkerRoutines'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const USE_ONLY: ManageLock = { locked: true, reason: BOX_MANAGE_REASON }
const UNKNOWN: ManageLock = { locked: true, reason: null }
const ROLE: ManageLock = { locked: true, reason: ROLE_REASON }
const BOX_MANAGE_TEXT = 'Only an admin or a manager of this Box can change this.'

describe('a coworker the caller only uses', () => {
    it('lists its routines with every switch greyed and says why', async () => {
        const onToggle = jest.fn()
        await render(<CoworkerRoutines name="Scout" routines={ROUTINES} savingKeys={[]} runningKeys={[]} lock={USE_ONLY} onToggle={onToggle} onRunNow={() => {}} onEdit={() => {}} onBack={() => {}} />)
        expect(screen.getByText(BOX_MANAGE_TEXT)).toBeTruthy()
        for (const routine of ROUTINES) expect(isSwitchDisabled(screen.getByLabelText(routine.name))).toBe(true)
        expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    })

    it('keeps the routine switches open to a manager', async () => {
        await render(<CoworkerRoutines name="Scout" routines={ROUTINES} savingKeys={[]} runningKeys={[]} onToggle={() => {}} onRunNow={() => {}} onEdit={() => {}} onBack={() => {}} />)
        expect(screen.queryByText(BOX_MANAGE_TEXT)).toBeNull()
        expect(isSwitchDisabled(screen.getByLabelText(ROUTINES[0].name))).toBe(false)
        expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(ROUTINES.length)
    })

    it('still runs a scheduled task now, a paused one included, and offers no run on a trigger', async () => {
        const onRunNow = jest.fn()
        await render(<CoworkerRoutines name="Scout" routines={ROUTINES} savingKeys={[]} runningKeys={[]} lock={USE_ONLY} onToggle={() => {}} onRunNow={onRunNow} onEdit={() => {}} onBack={() => {}} />)
        const runs = screen.getAllByRole('button', { name: 'Run now' })
        expect(runs).toHaveLength(ROUTINES.filter(routine => routine.kind === 'schedule').length)
        const paused = ROUTINES.findIndex(routine => !routine.enabled)
        await fireEvent.press(runs[paused])
        expect(onRunNow).toHaveBeenCalledWith(ROUTINES[paused])
    })

    it('shows the apps to connect with a greyed Connect that does nothing', async () => {
        const onConnect = jest.fn()
        await render(<CoworkerApps apps={APPS_TO_CONNECT} connectingKey={null} lock={USE_ONLY} onConnect={onConnect} onAdd={() => {}} onBack={() => {}} />)
        expect(screen.getByText(BOX_MANAGE_TEXT)).toBeTruthy()
        const [connect] = screen.getAllByRole('button', { name: 'Connect' })
        expect(connect.props.accessibilityState).toMatchObject({ disabled: true })
        await fireEvent.press(connect)
        expect(onConnect).not.toHaveBeenCalled()
    })
})

describe('a coworker whose level is not known yet', () => {
    it('keeps the routine switches greyed without saying why', async () => {
        const onToggle = jest.fn()
        await render(<CoworkerRoutines name="Scout" routines={ROUTINES} savingKeys={[]} runningKeys={[]} lock={UNKNOWN} onToggle={onToggle} onRunNow={() => {}} onEdit={() => {}} onBack={() => {}} />)
        expect(screen.queryByText(BOX_MANAGE_TEXT)).toBeNull()
        expect(screen.getByText('Ask Scout in the chat to set one up.')).toBeTruthy()
        for (const routine of ROUTINES) expect(isSwitchDisabled(screen.getByLabelText(routine.name))).toBe(true)
    })

    it('keeps Connect greyed without saying why', async () => {
        const onConnect = jest.fn()
        await render(<CoworkerApps apps={APPS_TO_CONNECT} connectingKey={null} lock={UNKNOWN} onConnect={onConnect} onAdd={() => {}} onBack={() => {}} />)
        expect(screen.queryByText(BOX_MANAGE_TEXT)).toBeNull()
        const [connect] = screen.getAllByRole('button', { name: 'Connect' })
        expect(connect.props.accessibilityState).toMatchObject({ disabled: true })
        await fireEvent.press(connect)
        expect(onConnect).not.toHaveBeenCalled()
    })
})

describe('a list of routines the hub refuses', () => {
    it("says the hub's reason, without a failure to try again", async () => {
        await render(<CoworkerRoutines name="Scout" routines={null} refusal="Your role doesn't allow this" savingKeys={[]} runningKeys={[]} lock={ROLE} onToggle={() => {}} onRunNow={() => {}} onEdit={() => {}} onBack={() => {}} />)
        expect(screen.getByText("Your role doesn't allow this")).toBeTruthy()
        expect(screen.queryByText(/Could not load/)).toBeNull()
    })

    it('still shows a failure that is not a refusal, whatever the role', async () => {
        await render(<CoworkerRoutines name="Scout" routines={null} failed savingKeys={[]} runningKeys={[]} lock={ROLE} onToggle={() => {}} onRunNow={() => {}} onEdit={() => {}} onBack={() => {}} />)
        expect(screen.getByText(/Could not load/)).toBeTruthy()
    })
})
