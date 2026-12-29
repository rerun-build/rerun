import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { fetchAgentKeys, saveAgentKeys } from '@/api/agent-keys'
import { answerForemanSecretRequest } from '@/api/foreman-secret'
import { installService, resolveServices } from '@/api/services'
import { runConnect } from '@/lib/oauth-connect'

import { HitlBlock } from './HitlBlock'
import { SecretWidget } from './SecretWidget'
import { ServiceWidget } from './ServiceWidget'

jest.mock('@/components/ui/BorderBeam', () => ({ BorderBeam: () => null }))
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('react-native-webview', () => ({ WebView: () => null }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/api/agent-keys', () => ({ fetchAgentKeys: jest.fn().mockResolvedValue({ keys: ['OLD_KEY'] }), saveAgentKeys: jest.fn().mockResolvedValue({ keys: [] }) }))
jest.mock('@/api/foreman-secret', () => ({ answerForemanSecretRequest: jest.fn().mockResolvedValue({ vaultEntry: { id: 'item-1', name: 'Serper' } }) }))
jest.mock('@/api/services', () => ({ resolveServices: jest.fn(), installService: jest.fn() }))
jest.mock('@/lib/oauth-connect', () => ({ runConnect: jest.fn() }))

const props = (kind: 'secret' | 'service', input: Record<string, unknown>) => ({ pending: { kind, toolCallId: 'call-1', input, output: undefined }, agentId: 'a1', coworkerName: 'Scout', webUrl: '', onAnswer: jest.fn(), onDismiss: jest.fn() })

const service = (slug: string, patch: object = {}) => ({ slug, name: slug.toUpperCase(), category: 'x', summary: '', icon: null, verified: true, authMethods: [{ id: 'oauth', label: 'OAuth', kind: 'oauth', recommended: true, inputs: [], requiresSecrets: false }], installStatus: null, pendingAuth: null, notFound: false, ...patch })

describe('SecretWidget', () => {
    it('writes the filled keys onto the coworker and tells it which ones it got', async () => {
        const secret = props('secret', { secrets: [{ key: 'API_KEY', label: 'API key' }, { key: 'OLD_KEY', label: 'Old key' }] })
        await render(<SecretWidget {...secret} />)
        await fireEvent.changeText(screen.getByLabelText('API key'), '  sk-123 ')
        await fireEvent.press(screen.getByLabelText('Save'))
        await waitFor(() => expect(secret.onAnswer).toHaveBeenCalled())
        expect(saveAgentKeys).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'a1', { API_KEY: 'sk-123' })
        expect(secret.onAnswer.mock.calls[0][0]).toContain('- API_KEY: provided (stored as a coworker variable)\n- OLD_KEY: skipped')
    })

    it('declines in the words the coworker reads', async () => {
        const secret = props('secret', { secrets: [{ key: 'API_KEY', label: 'API key' }] })
        await render(<SecretWidget {...secret} />)
        await fireEvent.press(screen.getByLabelText('Skip'))
        expect(secret.onAnswer).toHaveBeenCalledWith('[User declined to provide the credentials]')
    })
})

describe('a form of the Chief of Staff that sends the key to the Vault', () => {
    const vaultForm = { v: 2, secrets: [{ key: 'SERPER_API_KEY', label: 'Serper key' }], vault: { name: 'Serper', agentIds: ['nova'] } }

    it('answers it through its conversation, and tells the Chief of Staff the Vault holds the key', async () => {
        const secret = { ...props('secret', vaultForm), agentId: 'foreman', conversation: { sessionId: 'conv-1', scope: 'foreman' as const } }
        await render(<HitlBlock {...secret} />)
        expect(screen.getByText("Saved in your workspace's Vault. Never sent to the model.")).toBeTruthy()
        await fireEvent.changeText(screen.getByLabelText('Serper key'), 'serper-123')
        await fireEvent.press(screen.getByLabelText('Save'))
        await waitFor(() => expect(secret.onAnswer).toHaveBeenCalled())
        expect(answerForemanSecretRequest).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'conv-1', { SERPER_API_KEY: 'serper-123' })
        expect(secret.onAnswer.mock.calls[0][0]).toContain('- SERPER_API_KEY: provided (stored in the Vault)')
        expect(saveAgentKeys).not.toHaveBeenCalledWith(expect.anything(), 'foreman', expect.anything())
        expect(fetchAgentKeys).not.toHaveBeenCalledWith(expect.anything(), 'foreman')
    })

    it('saves nothing outside a conversation of the Chief of Staff', async () => {
        const secret = { ...props('secret', vaultForm), conversation: { sessionId: 's1', scope: 'agent' as const } }
        await render(<SecretWidget {...secret} />)
        await fireEvent.changeText(screen.getByLabelText('Serper key'), 'serper-123')
        await fireEvent.press(screen.getByLabelText('Save'))
        expect(await screen.findByText('Could not save the credentials')).toBeTruthy()
        expect(secret.onAnswer).not.toHaveBeenCalled()
    })
})

describe('a key request the app cannot draw', () => {
    it('sends it to the web, never to the chat', async () => {
        const secret = props('secret', { v: 3, secrets: [{ key: 'API_KEY', label: 'API key' }], vault: { name: 'API key' } })
        await render(<HitlBlock {...secret} />)
        expect(screen.getByText('Type it from Rerun on the web, never in this chat.')).toBeTruthy()
        expect(screen.queryByText('Reply below, or')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Dismiss credential request'))
        expect(secret.onDismiss).toHaveBeenCalledTimes(1)
        expect(secret.onAnswer).not.toHaveBeenCalled()
    })
})

describe('ServiceWidget', () => {
    it('signs an app in through the browser, counts one already connected, and answers once all are settled', async () => {
        jest.mocked(resolveServices).mockResolvedValue([service('gmail', { installStatus: 'active' }), service('notion')] as never)
        jest.mocked(installService).mockResolvedValue({ status: 'needs_auth', slug: 'notion', name: 'NOTION', pendingAuth: 'oauth', connectUrl: '', message: '' })
        jest.mocked(runConnect).mockResolvedValue({ status: 'connected' })
        const services = props('service', { services: [{ slug: 'gmail' }, { slug: 'notion' }] })
        await render(<ServiceWidget {...services} />)
        await fireEvent.press(await screen.findByLabelText('Connect'))
        await waitFor(() => expect(services.onAnswer).toHaveBeenCalledWith('App setup result:\n- GMAIL: connected\n- NOTION: connected\n\nPlease continue.'))
        expect(runConnect).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'a1', 'notion')
    })

    it('leaves an app skipped when the person passes on it', async () => {
        jest.mocked(resolveServices).mockResolvedValue([service('notion')] as never)
        const services = props('service', { services: [{ slug: 'notion' }] })
        await render(<ServiceWidget {...services} />)
        await fireEvent.press(await screen.findByLabelText('Not now'))
        await waitFor(() => expect(services.onAnswer).toHaveBeenCalledWith('App setup result:\n- NOTION: skipped\n\nPlease continue.'))
    })

    it('connects the apps to the coworker the Chief of Staff names, and only in its chat', async () => {
        jest.mocked(resolveServices).mockResolvedValue([service('notion')] as never)
        const input = { services: [{ slug: 'notion' }], agentId: 'nova' }
        await render(<ServiceWidget {...props('service', input)} />)
        await screen.findByLabelText('Connect')
        expect(resolveServices).toHaveBeenLastCalledWith(expect.anything(), 'a1', [{ slug: 'notion', reason: undefined }])

        await render(<ServiceWidget {...props('service', input)} agentId="foreman" />)
        await screen.findByLabelText('Connect')
        expect(resolveServices).toHaveBeenLastCalledWith(expect.anything(), 'nova', [{ slug: 'notion', reason: undefined }])
    })

    it('says "Or for free" before the computer only under an app that costs something', async () => {
        const paidApp = { authMethods: [{ id: 'app', label: 'Account', kind: 'app', recommended: true, inputs: [], requiresSecrets: false }] }
        jest.mocked(resolveServices).mockResolvedValue([service('whatsapp-pro', paidApp)] as never)
        await render(<ServiceWidget {...props('service', { services: [{ slug: 'whatsapp-pro', computer: { site: 'WhatsApp Web' } }] })} />)
        expect(await screen.findByText('Or for free')).toBeTruthy()

        jest.mocked(resolveServices).mockResolvedValue([service('linkedin')] as never)
        await render(<ServiceWidget {...props('service', { services: [{ slug: 'linkedin', computer: { site: 'LinkedIn' } }] })} />)
        expect(await screen.findByText('Or')).toBeTruthy()
        expect(screen.queryByText('Or for free')).toBeNull()
    })
})
