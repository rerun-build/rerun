import type { WorkspaceVault, WorkspaceVaultEntry } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { VaultConnected } from './VaultConnected'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null, Rect: () => null, Circle: () => null, G: () => null }))

const entry = (over: Partial<WorkspaceVaultEntry>): WorkspaceVaultEntry => ({ id: 'vlt_key', kind: 'secret', slug: null, name: 'OpenAI key', account: null, icon: null, state: 'connected', signsIn: false, sharedWithAll: false, coworkerIds: ['mia'], hiddenCoworkers: 0, canChange: true, detail: null, variables: ['OPENAI_API_KEY'], ...over })
const LOGIN = entry({ id: 'vlt_login', name: 'Portal', account: 'ops@acme.test', detail: 'portal.test', login: { site: 'portal.test' }, variables: ['LOGIN_PORTAL_TEST_PASSWORD'] })

const vault = (entries: WorkspaceVaultEntry[]): WorkspaceVault => ({ entries, coworkers: [{ id: 'mia', name: 'Mia', kind: 'coworker', boxId: null, canManage: true }], boxes: [], canAdd: true, isAdmin: true })

describe('What the Vault holds besides apps', () => {
    it('tells a login a coworker made on a site from a secret, and opens it', async () => {
        const onEntry = jest.fn()
        const idle = jest.fn()
        await render(<VaultConnected vault={vault([entry({}), LOGIN])} catalog={new Map()} health={null} onHealth={idle} reconnecting={null} onEntry={onEntry} onReconnect={idle} onConnect={idle} onWeb={idle} onBrowse={idle} />)

        expect(screen.getByText('Secret · Mia')).toBeTruthy()
        await fireEvent.press(screen.getByText('Login · Mia'))
        expect(onEntry).toHaveBeenCalledWith(LOGIN)
    })
})
