import type { AddonSummary } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Alert, type AlertButton } from 'react-native'

import { setAddOnMailLevels } from '@/api/addons'

import { MailLevels } from './MailLevels'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@/api/addons', () => ({ setAddOnMailLevels: jest.fn() }))
jest.mock('@/components/ui/NativeMenu', () => {
    const { Pressable, Text, View } = jest.requireActual('react-native')
    return {
        ValueMenu: ({ label, value, children }: { label: string; value: string; children: React.ReactNode }) => (
            <View>
                <Text>{`${label}: ${value}`}</Text>
                {children}
            </View>
        ),
        MenuToggle: ({ label, onChange }: { label: string; onChange: () => void }) => (
            <Pressable onPress={onChange}>
                <Text>{label}</Text>
            </Pressable>
        ),
    }
})

const caller = { accessToken: 'token', workspaceId: 7 }
const row = (id: string, name: string, mailLevel: 'open' | 'strict' | 'off', locked = false): AddonSummary['coworkers'][number] => ({ id, name, locked, accountId: null, detail: `${id}@rerun.email`, events: mailLevel === 'off' ? [] : ['mail'], unreached: false, mailLevel })
const email = (coworkers: AddonSummary['coworkers'], receivesMail = true): AddonSummary => ({ slug: 'email', connected: true, machine: null, accounts: [], everyCoworker: true, coworkers, team: [], receivesMail, cost: null })

const change = jest.fn((_next: AddonSummary, save: (caller: { accessToken: string; workspaceId: number }) => Promise<void>) => void save(caller))
const levels = () => change.mock.calls[0][0].coworkers.map(coworker => [coworker.mailLevel, coworker.events])
const pick = (index: number, level: string) => act(async () => fireEvent.press(screen.getAllByText(level)[index]))

beforeEach(() => jest.clearAllMocks())

describe('the mail levels on the phone', () => {
    it('sets every coworker once the person agreed to write over levels that differ', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        await render(<MailLevels addOn={email([row('foreman', 'Chief of Staff', 'off'), row('nora', 'Nora', 'open'), row('lea', 'Lea', 'strict')])} change={change} />)
        expect(screen.getByText('All coworkers: Mixed')).toBeTruthy()
        await pick(0, 'Strict')
        expect(change).not.toHaveBeenCalled()
        expect(alert.mock.calls[0][0]).toBe('Set 3 coworkers to Strict?')
        const confirm = (alert.mock.calls[0][2] as AlertButton[])[1]
        await act(async () => confirm.onPress?.())
        expect(levels()).toEqual([['strict', ['mail']], ['strict', ['mail']], ['strict', ['mail']]])
        expect(setAddOnMailLevels).toHaveBeenCalledWith(caller, [{ coworkerId: 'foreman', level: 'strict' }, { coworkerId: 'nora', level: 'strict' }])
    })

    it('sets them without asking when they were all on one level', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        await render(<MailLevels addOn={email([row('nora', 'Nora', 'open'), row('lea', 'Lea', 'open')])} change={change} />)
        await pick(0, 'Off')
        expect(alert).not.toHaveBeenCalled()
        expect(levels()).toEqual([['off', []], ['off', []]])
    })

    it('changes one coworker alone', async () => {
        await render(<MailLevels addOn={email([row('nora', 'Nora', 'open'), row('lea', 'Lea', 'open')])} change={change} />)
        await pick(2, 'Strict')
        expect(setAddOnMailLevels).toHaveBeenCalledWith(caller, [{ coworkerId: 'lea', level: 'strict' }])
    })

    it('only shows the level of a coworker the caller may not change, and of all when no mail comes in', async () => {
        const { rerender } = await render(<MailLevels addOn={email([row('foreman', 'Chief of Staff', 'strict', true), row('nora', 'Nora', 'open')])} change={change} />)
        expect(screen.queryByText('Chief of Staff: Strict')).toBeNull()
        expect(screen.getByText('Nora: Open')).toBeTruthy()
        await rerender(<MailLevels addOn={email([row('nora', 'Nora', 'open')], false)} change={change} />)
        expect(screen.queryByText('Nora: Open')).toBeNull()
        expect(screen.getByText('This workspace receives no email.')).toBeTruthy()
    })
})
