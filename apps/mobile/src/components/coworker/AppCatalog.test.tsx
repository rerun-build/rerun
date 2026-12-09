import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ServiceSearchResultView } from '@rerun/contracts'

import { AppCatalog } from './AppCatalog'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
jest.mock('expo-image', () => ({ Image: () => null }))

const app = (slug: string, name: string, category: string, installed = false): ServiceSearchResultView => ({ slug, name, category, summary: `${name} for Scout`, icon: null, requiresSecrets: false, installed, installStatus: installed ? 'active' : null, verified: true, multiInstance: false })

const CATALOG = [app('gmail', 'Gmail', 'productivity', true), app('slack', 'Slack', 'productivity'), app('hubspot', 'HubSpot', 'crm'), app('mystery', 'Mystery', 'unlisted')]

const noop = () => {}

describe('the catalog an app is added from', () => {
    it('groups the apps under the names of their categories, the ones the coworker has marked Added', async () => {
        const onAdd = jest.fn()
        await render(<AppCatalog name="Scout" services={CATALOG} query="" onQuery={noop} addingSlug={null} onAdd={onAdd} onBack={noop} />)
        expect(screen.getByText('Add an app to Scout')).toBeTruthy()
        expect(screen.getByText('Productivity')).toBeTruthy()
        expect(screen.getByText('CRM')).toBeTruthy()
        expect(screen.getByText('Other')).toBeTruthy()
        expect(screen.getByText('Added')).toBeTruthy()
        const adds = screen.getAllByRole('button', { name: 'Add' })
        expect(adds).toHaveLength(3)
        await fireEvent.press(adds[0])
        expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ slug: 'slack' }))
    })

    it('greys every Add while one app is being added', async () => {
        await render(<AppCatalog name="Scout" services={CATALOG} query="" onQuery={noop} addingSlug="slack" onAdd={noop} onBack={noop} />)
        for (const add of screen.getAllByRole('button', { name: 'Add' })) expect(add.props.accessibilityState).toMatchObject({ disabled: true })
    })

    it('greys every Add for a caller who cannot change the coworker', async () => {
        await render(<AppCatalog name="Scout" services={CATALOG} query="" onQuery={noop} addingSlug={null} locked onAdd={noop} onBack={noop} />)
        for (const add of screen.getAllByRole('button', { name: 'Add' })) expect(add.props.accessibilityState).toMatchObject({ disabled: true })
    })

    it('offers Connect for an app added whose sign-in was left', async () => {
        const onAdd = jest.fn()
        const waiting = { ...app('linear', 'Linear', 'productivity'), installStatus: 'needs_auth' as const }
        await render(<AppCatalog name="Scout" services={[waiting]} query="" onQuery={noop} addingSlug={null} onAdd={onAdd} onBack={noop} />)
        expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
        await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
        expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ slug: 'linear' }))
    })

    it('says when nothing matches the search', async () => {
        await render(<AppCatalog name="Scout" services={[]} query="  zapier " onQuery={noop} addingSlug={null} onAdd={noop} onBack={noop} />)
        expect(screen.getByText('No app matches “zapier”.')).toBeTruthy()
    })
})
