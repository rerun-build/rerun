import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'

import { TemplateLibrary } from './TemplateLibrary'

const mockInstall = jest.fn()
const mockFetchTemplates = jest.fn()
const mockFetchBoxes = jest.fn()
const mockUpgrade = jest.fn()
const mockBoxes = [
    { id: 'sales', name: 'Sales', createdAt: null, managed: true, visibility: 'workspace', access: 'manage' },
    { id: 'ops', name: 'Ops', createdAt: null, managed: true, visibility: 'workspace', access: 'manage' },
]
const mockTemplate = (slug: string, title: string, agentNames: string[]) => ({ slug, title, tagline: 'Finds leads', category: 'sales', featured: false, agentNames, cardImageLightUrl: null, cardImageDarkUrl: null })

jest.mock('@/api/board', () => ({
    fetchTemplates: () => mockFetchTemplates(),
    fetchBoxes: () => mockFetchBoxes(),
    fetchBoard: async () => ({ agents: [], overview: [], boxes: [] }),
    installTemplate: (...args: unknown[]) => mockInstall(...args),
}))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { workspace: { id: 7 } } }), useWorkspacePermissions: () => new Set(['coworkers.create']) }))
jest.mock('@/store/useStoreBilling', () => ({ useUpgrade: () => mockUpgrade }))
jest.mock('@/components/layout/SheetChrome', () => ({ SheetChrome: () => null }))
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

describe('the template library', () => {
    beforeEach(() => {
        mockInstall.mockReset()
        mockUpgrade.mockReset()
        mockFetchTemplates.mockReset().mockResolvedValue([mockTemplate('lead-finder', 'Lead finder', ['Scout']), mockTemplate('editorial', 'Editorial only', [])])
        mockFetchBoxes.mockReset().mockResolvedValue(mockBoxes)
        jest.spyOn(Alert, 'alert').mockReset()
        jest.mocked(router.replace).mockClear()
    })

    const install = async () => {
        await render(<TemplateLibrary />)
        await waitFor(() => expect(screen.getByText('Lead finder')).toBeTruthy())
        await fireEvent.press(screen.getByLabelText('Lead finder'))
        await fireEvent.press(screen.getByText('Install Lead finder'))
    }

    // A template already in the workspace creates nothing, whatever the Box picked: it is offered as it is.
    it('says a template is already installed instead of passing it off as a new one', async () => {
        mockInstall.mockResolvedValue({ imported: 0, inactive: 0, agentIds: ['agent-scout'], failed: [], warnings: [], alreadyInstalled: true })
        await install()
        await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Lead finder', '"Lead finder" is already on your board', expect.any(Array)))
        expect(router.replace).not.toHaveBeenCalled()
    })

    it('says what did not land whole once the chat is open', async () => {
        mockInstall.mockResolvedValue({ imported: 2, inactive: 1, agentIds: ['agent-scout'], failed: [{ name: 'Ledger', error: 'timeout' }], warnings: [], alreadyInstalled: false })
        await install()
        await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Lead finder', expect.stringMatching(/2 coworkers.*Ledger could not be imported\./)))
    })

    it('says why it cannot install where the caller manages no Box', async () => {
        mockFetchBoxes.mockResolvedValue([])
        await render(<TemplateLibrary />)
        await waitFor(() => expect(screen.getByText(/You need a Box you manage/)).toBeTruthy())
        expect(screen.queryByText('Lead finder')).toBeNull()
        expect(screen.queryByText(/Install/)).toBeNull()
    })

    it('says the library could not load, and tries again', async () => {
        mockFetchTemplates.mockRejectedValueOnce(new Error('offline'))
        await render(<TemplateLibrary />)
        await waitFor(() => expect(screen.getByText("Couldn't load the templates")).toBeTruthy())
        await fireEvent.press(screen.getByText('Retry'))
        await waitFor(() => expect(screen.getByText('Lead finder')).toBeTruthy())
    })

    it('lists the templates that install coworkers, and opens the first one installed in the Box picked', async () => {
        mockInstall.mockResolvedValue({ imported: 1, inactive: 0, agentIds: ['agent-scout'], failed: [], warnings: [], alreadyInstalled: false })
        await render(<TemplateLibrary />)
        await waitFor(() => expect(screen.getByText('Lead finder')).toBeTruthy())
        expect(screen.queryByText('Editorial only')).toBeNull()

        await fireEvent.press(screen.getByLabelText('Lead finder'))
        await fireEvent.press(screen.getByLabelText('Ops'))
        await fireEvent.press(screen.getByText('Install Lead finder'))

        await waitFor(() => expect(mockInstall).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'lead-finder', 'ops'))
        await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/chat/[id]', params: expect.objectContaining({ to: 'agent-scout' }) })))
    })

    it('offers the plan when the workspace has none', async () => {
        mockInstall.mockRejectedValue(new ApiError(422, 'No plan', null, 'noActivePlan'))
        await render(<TemplateLibrary />)
        await waitFor(() => expect(screen.getByText('Lead finder')).toBeTruthy())
        await fireEvent.press(screen.getByLabelText('Lead finder'))
        await fireEvent.press(screen.getByText('Install Lead finder'))
        await waitFor(() => expect(mockUpgrade).toHaveBeenCalled())
    })
})
