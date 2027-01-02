import type { WorkspaceVaultEntry } from '@rerun/contracts'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { replaceVaultValues } from '@/api/vault'

import { SecretValueSetting } from './SecretValueSetting'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null, Rect: () => null, Circle: () => null, G: () => null }))
jest.mock('@/api/vault', () => ({ replaceVaultValues: jest.fn(async () => {}) }))

const caller = { accessToken: 'token', workspaceId: 7 }

const entry = (over: Partial<WorkspaceVaultEntry> = {}): WorkspaceVaultEntry => ({ id: 'vlt_wp', kind: 'secret', slug: null, name: 'WordPress login', account: null, icon: null, state: 'connected', signsIn: false, sharedWithAll: false, coworkerIds: [], hiddenCoworkers: 0, canChange: true, detail: 'WP_USER, WP_APP_PASSWORD', variables: ['WP_USER', 'WP_APP_PASSWORD'], ...over })

beforeEach(() => jest.clearAllMocks())

describe("A secret's value (RER-1640)", () => {
    it('shows nothing on an app, nor on a build of the hub that sends no variables', async () => {
        await render(<SecretValueSetting caller={caller} entry={entry({ kind: 'service', variables: undefined })} onSaved={jest.fn()} />)
        expect(screen.queryByText('Value')).toBeNull()
        await render(<SecretValueSetting caller={caller} entry={entry({ variables: undefined })} onSaved={jest.fn()} />)
        expect(screen.queryByText('Value')).toBeNull()
    })

    it('sends only the variables typed, then empties the fields and says it is replaced', async () => {
        const onSaved = jest.fn()
        await render(<SecretValueSetting caller={caller} entry={entry()} onSaved={onSaved} />)

        await fireEvent.changeText(screen.getByLabelText('WP_APP_PASSWORD'), 'abcd efgh')
        await fireEvent.press(screen.getByText('Replace'))

        await waitFor(() => expect(onSaved).toHaveBeenCalled())
        expect(replaceVaultValues).toHaveBeenCalledWith(caller, 'vlt_wp', { WP_APP_PASSWORD: 'abcd efgh' })
        expect(await screen.findByText('Replaced')).toBeTruthy()
        expect(screen.getByLabelText('WP_APP_PASSWORD').props.value).toBe('')
    })

    it('says why the hub refused, and keeps what was typed', async () => {
        jest.mocked(replaceVaultValues).mockRejectedValueOnce(new Error('Lea already gets WP_USER from another Vault entry'))
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        await render(<SecretValueSetting caller={caller} entry={entry()} onSaved={jest.fn()} />)

        await fireEvent.changeText(screen.getByLabelText('WP_USER'), 'admin2')
        await fireEvent.press(screen.getByText('Replace'))

        await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not save the change', 'Lea already gets WP_USER from another Vault entry'))
        expect(screen.getByLabelText('WP_USER').props.value).toBe('admin2')
    })

    it('takes a new password for a login a coworker made on a site', async () => {
        await render(<SecretValueSetting caller={caller} entry={entry({ name: 'Portal', account: 'ops@acme.test', login: { site: 'portal.test' }, detail: 'portal.test', variables: ['LOGIN_PORTAL_TEST_PASSWORD'] })} onSaved={jest.fn()} />)
        expect(screen.getByLabelText('LOGIN_PORTAL_TEST_PASSWORD').props.secureTextEntry).toBe(true)
    })

    it('lets a member who may not change the secret type nothing', async () => {
        await render(<SecretValueSetting caller={caller} entry={entry({ canChange: false })} onSaved={jest.fn()} />)
        expect(screen.getByLabelText('WP_USER').props.editable).toBe(false)
    })
})
