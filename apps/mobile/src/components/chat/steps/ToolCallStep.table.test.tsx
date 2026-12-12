import mobileCards from '@rerun/i18n/messages/en/mobileCards.json'
import mobileChat from '@rerun/i18n/messages/en/mobileChat.json'
import mobileSteps from '@rerun/i18n/messages/en/mobileSteps.json'
import tools from '@rerun/i18n/messages/en/tools.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'
import { IntlProvider } from 'use-intl'

import { ToolCallStep } from '@/components/chat/steps/StepGroup'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: null, me: null }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))

async function show(toolName: string, input: unknown, output: unknown = 'OK, 1 statement(s), 1 row(s) affected') {
    await render(
        <IntlProvider locale="en" messages={{ mobileCards, mobileChat, mobileSteps, tools } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <ToolCallStep toolName={toolName} state="output-available" input={input} output={output} agentId="agent-1" />
        </IntlProvider>,
    )
}

describe('ToolCallStep on a table', () => {
    beforeEach(() => jest.mocked(router.push).mockClear())

    it('names the table a step created and opens its rows over the chat', async () => {
        await show('db_execute', { statements: [{ sql: 'CREATE TABLE leads_queue (name TEXT)' }, { sql: 'INSERT INTO leads_queue VALUES (?)' }] })
        expect(screen.getByText('Created table')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Open the Leads queue table'))
        expect(router.push).toHaveBeenCalledWith({ pathname: '/coworker/[id]/table', params: { id: 'agent-1', table: 'leads_queue', scope: 'agent' } })
    })

    it('opens a table of the Box database as shared', async () => {
        await show('shared_db_query', { sql: 'SELECT * FROM deals' }, { rows: [] })
        expect(screen.getByText('Read table')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Open the Deals table'))
        expect(router.push).toHaveBeenCalledWith({ pathname: '/coworker/[id]/table', params: { id: 'agent-1', table: 'deals', scope: 'shared' } })
    })

    it('keeps the plain step when the statement failed', async () => {
        await show('db_execute', { sql: 'INSERT INTO leads VALUES (1)' }, 'Execution failed: no such table: leads')
        expect(screen.queryByText('Updated table')).toBeNull()
        expect(screen.queryByLabelText('Open the Leads table')).toBeNull()
    })
})
