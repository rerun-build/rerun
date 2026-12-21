import { render, screen } from '@testing-library/react-native'
import type { ComponentProps } from 'react'
import { Text } from 'react-native'

import { HomeBoxes } from '@/components/boxes/HomeBoxes'
import { homeBoxSections, toHomeCoworkers } from '@/components/home/board'

const team = toHomeCoworkers(
    [
        { id: 'scout', name: 'Scout', handle: null, description: null, templateId: null, status: 'waiting_human', workspaceId: 7, spaceId: 'sales', disabledAt: null, disabledReason: null },
        { id: 'pulse', name: 'Pulse', handle: null, description: null, templateId: null, status: 'idle', workspaceId: 7, spaceId: 'sales', disabledAt: null, disabledReason: null },
    ],
    []
)
jest.mock('@/components/home/workspace-device-list', () => ({ workspaceDeviceList: () => ({}), useWorkspaceDeviceList: () => [[], () => {}] }))

const sections = homeBoxSections(team, team, [{ id: 'sales', name: 'Sales', createdAt: null, managed: true }], 'Untitled Box')
// Played only on the first paint of the Home: off here, it never builds an animation.
const fill = { playing: false, rowEntering: () => undefined } as unknown as ComponentProps<typeof HomeBoxes>['fill']

const drawn = (collapsed: string[]) => render(<HomeBoxes sections={sections} fill={fill} collapsed={collapsed} onToggle={() => {}} onOpen={() => {}} row={coworker => <Text>{coworker.name}</Text>} />)

describe('HomeBoxes', () => {
    it('shows how many coworkers a Box holds beside its name, open or folded', async () => {
        await drawn([])
        expect(screen.getByText('2')).toBeTruthy()
        expect(screen.getByText('Scout')).toBeTruthy()
    })

    it('says how many coworkers wait for you once the Box is folded', async () => {
        await drawn(['sales'])
        expect(screen.queryByText('Scout')).toBeNull()
        expect(screen.getByText('1')).toBeTruthy()
        expect(screen.getByLabelText('Sales, 2').props.accessibilityValue).toEqual({ text: '1 coworker waits for you' })
    })
})
