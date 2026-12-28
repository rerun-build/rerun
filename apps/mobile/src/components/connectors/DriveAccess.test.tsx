import type { WorkspaceVaultEntry } from '@rerun/contracts'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'

import { readDriveFolders, setVaultDriveScope } from '@/api/vault'

import { DriveAccessSetting } from './DriveAccessSetting'
import { DriveFolderPicker } from './DriveFolderPicker'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null, Rect: () => null }))
jest.mock('@/api/vault', () => ({ readDriveFolders: jest.fn(), setVaultDriveScope: jest.fn(async () => {}) }))

const caller = { accessToken: 'token', workspaceId: 7 }
const MARKETING = { folderId: 'F1', path: [{ id: 'F1', name: 'AI Marketing OS' }] }

const entry = (over: Partial<WorkspaceVaultEntry> = {}): WorkspaceVaultEntry => ({ id: 'vlt_1', kind: 'service', slug: 'google-drive', name: 'Google Drive', account: 'me@x.com', icon: null, state: 'connected', signsIn: true, sharedWithAll: false, coworkerIds: [], hiddenCoworkers: 0, canChange: true, detail: null, driveFolders: null, ...over })

beforeEach(() => jest.clearAllMocks())

describe('Access of a Google Drive account', () => {
    it('shows nothing on another app', async () => {
        await render(<DriveAccessSetting caller={caller} entry={entry({ driveFolders: undefined })} onSaved={jest.fn()} />)
        expect(screen.queryByText('Access')).toBeNull()
    })

    it('counts the folders it is held to, opens their page, and goes back to the whole Drive', async () => {
        const onSaved = jest.fn()
        await render(<DriveAccessSetting caller={caller} entry={entry({ driveFolders: [MARKETING] })} onSaved={onSaved} />)
        expect(screen.getByText('1 folder')).toBeTruthy()

        await fireEvent.press(screen.getByText('Some folders'))
        expect(router.push).toHaveBeenCalledWith({ pathname: '/connectors/drive-folders', params: { id: 'vlt_1' } })

        await fireEvent.press(screen.getByText('Whole Drive'))
        await waitFor(() => expect(onSaved).toHaveBeenCalled())
        expect(setVaultDriveScope).toHaveBeenCalledWith(caller, 'vlt_1', null)
    })

    it('ticks a folder, and shows the folders under a ticked one as ticked with it', async () => {
        jest.mocked(readDriveFolders).mockImplementation(async (_caller, _id, query) => ({ folders: query.parent === 'F1' ? [{ id: 'F2', name: 'Briefs', hasChildren: false }] : [{ id: 'F1', name: 'AI Marketing OS', hasChildren: true }] }))
        const onToggle = jest.fn()
        await render(<DriveFolderPicker caller={caller} itemId="vlt_1" top="myDrive" query="" picks={[MARKETING]} onToggle={onToggle} />)

        await fireEvent.press(await screen.findByLabelText('AI Marketing OS'))
        const briefs = await screen.findByText('Briefs')
        expect(screen.getAllByRole('checkbox').map(box => box.props.accessibilityState)).toEqual([
            { checked: true, disabled: false },
            { checked: true, disabled: true },
        ])
        await fireEvent.press(briefs)
        expect(onToggle).not.toHaveBeenCalled()

        await fireEvent.press(screen.getByText('AI Marketing OS'))
        expect(onToggle).toHaveBeenCalledWith(MARKETING, false)
    })

    it('places a folder found by name under My Drive only when it sits there', async () => {
        jest.mocked(readDriveFolders).mockResolvedValue({
            hits: [
                { folder: { id: 'F2', name: 'Briefs', hasChildren: false }, path: [{ id: 'F1', name: 'AI Marketing OS' }, { id: 'F2', name: 'Briefs' }], inMyDrive: true },
                { folder: { id: 'S1', name: 'Briefs from the agency', hasChildren: false }, path: [{ id: 'S1', name: 'Briefs from the agency' }], inMyDrive: false },
            ],
        })
        await render(<DriveFolderPicker caller={caller} itemId="vlt_1" top="myDrive" query="brief" picks={[]} onToggle={jest.fn()} />)
        expect(await screen.findByText('Briefs from the agency')).toBeTruthy()
        expect(screen.getAllByText(/My Drive/).map(node => node.props.children)).toEqual(['My Drive / AI Marketing OS'])
    })

    it('says the folders could not be loaded rather than showing an empty Drive', async () => {
        jest.mocked(readDriveFolders).mockRejectedValue(new Error('500'))
        await render(<DriveFolderPicker caller={caller} itemId="vlt_1" top="myDrive" query="" picks={[]} onToggle={jest.fn()} />)
        expect(await screen.findByText("Couldn't load the folders")).toBeTruthy()
        expect(screen.queryByText('No folders')).toBeNull()
    })
})
