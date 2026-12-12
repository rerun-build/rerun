import mobileCards from '@rerun/i18n/messages/en/mobileCards.json'
import mobileCoworker from '@rerun/i18n/messages/en/mobileCoworker.json'
import type { CoworkerTable as CoworkerTableView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { IntlProvider } from 'use-intl'

import { CoworkerTable } from '@/components/coworker/CoworkerTable'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)

const LEADS: CoworkerTableView = {
    table: 'leads',
    scope: 'shared',
    columns: ['id', 'name', 'company', 'email'],
    rows: [
        { id: 1, name: 'Ada Byron', company: 'Analytical Co', email: 'ada@analytical.com' },
        { id: 2, name: 'Grace Hopper', company: 'Cobol Labs', email: null },
    ],
    total: 24,
}

async function show(view: CoworkerTableView | null, failed = false) {
    await render(
        <IntlProvider locale="en" messages={{ mobileCards, mobileCoworker } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <CoworkerTable table="leads" view={view} failed={failed} />
        </IntlProvider>,
    )
}

describe('CoworkerTable', () => {
    it('lists each row by its name and one detail, and how much of the table it holds', async () => {
        await show(LEADS)
        expect(screen.getByText('Leads')).toBeTruthy()
        expect(screen.getByText('24 rows · 4 columns')).toBeTruthy()
        expect(screen.getByText('Box database')).toBeTruthy()
        expect(screen.getByText('Ada Byron')).toBeTruthy()
        expect(screen.getByText('Analytical Co')).toBeTruthy()
        expect(screen.getByText('2 of 24')).toBeTruthy()
    })

    it('opens a row on all its fields in place, an empty one written as a dash', async () => {
        await show(LEADS)
        expect(screen.queryByText('email')).toBeNull()
        await fireEvent.press(screen.getByText('Grace Hopper'))
        expect(screen.getByText('email')).toBeTruthy()
        expect(screen.getByText('—')).toBeTruthy()
    })

    it('counts a single row in the singular', async () => {
        await show({ ...LEADS, rows: LEADS.rows.slice(0, 1), total: 1 })
        expect(screen.getByText('1 row · 4 columns')).toBeTruthy()
    })

    it('says a table without rows is empty', async () => {
        await show({ ...LEADS, rows: [], total: 0 })
        expect(screen.getByText('This table has no rows yet.')).toBeTruthy()
    })
})
