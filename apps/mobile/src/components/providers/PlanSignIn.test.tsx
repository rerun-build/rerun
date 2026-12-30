import { fireEvent, render, screen } from '@testing-library/react-native'

import { AntigravitySignIn, DeviceCodeSignIn } from './PlanSignIn'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const REFUSED = 'Google did not accept this code. Get a new link and sign in again.'

const props = { code: '', onCode: jest.fn(), onOpenGoogle: jest.fn(), onPaste: jest.fn(), onSubmit: jest.fn(), ending: { kind: 'reconnect' as const }, onBack: jest.fn() }

describe('the Google AI sign-in of the app', () => {
    it('says why a code was turned away on the step that asks for a new link', async () => {
        await render(<AntigravitySignIn {...props} phase="expired" error={REFUSED} />)
        expect(screen.getByText(REFUSED)).toBeTruthy()
        expect(screen.getByText('Get a new link')).toBeTruthy()
    })

    it('says why the link could not be had', async () => {
        await render(<AntigravitySignIn {...props} phase="idle" error="This machine could not start Google's sign-in." />)
        expect(screen.getByText("This machine could not start Google's sign-in.")).toBeTruthy()
    })
})

describe('the warning about a Google AI plan', () => {
    const RISK = 'Google can suspend your Antigravity access'

    it('shows until Google is open, and leads to an API key instead', async () => {
        const onUseKey = jest.fn()
        const { rerender } = await render(<AntigravitySignIn {...props} phase="idle" error={null} onUseKey={onUseKey} />)
        expect(screen.getByText(RISK)).toBeTruthy()
        await fireEvent.press(screen.getByText('Use an API key'))
        expect(onUseKey).toHaveBeenCalledTimes(1)
        await rerender(<AntigravitySignIn {...props} phase="waiting" error={null} onUseKey={onUseKey} />)
        expect(screen.queryByText(RISK)).toBeNull()
    })

    it('offers no key where none can be added', async () => {
        await render(<AntigravitySignIn {...props} phase="idle" error={null} />)
        expect(screen.getByText(RISK)).toBeTruthy()
        expect(screen.queryByText('Use an API key')).toBeNull()
    })
})

describe('the device code sign-ins of the app', () => {
    const waiting = { phase: 'waiting' as const, pending: { userCode: 'ABCD-1234', verificationUrl: 'https://www.kimi.com/code/authorize_device' }, expired: false, error: null, onGetCode: jest.fn(), ending: { kind: 'reconnect' as const }, onBack: jest.fn() }

    it("keeps Kimi's code in sight with a link to Kimi's page while it waits", async () => {
        await render(<DeviceCodeSignIn provider="kimi" {...waiting} />)
        expect(screen.getByTestId('kimi-code')).toBeTruthy()
        expect(screen.getByText('ABCD-1234')).toBeTruthy()
        expect(screen.getByText('Open Kimi')).toBeTruthy()
    })

    it('offers a new code once the last one ran out, on the same screen as Grok', async () => {
        await render(<DeviceCodeSignIn provider="kimi" {...waiting} phase="idle" pending={null} expired />)
        expect(screen.getByText('Get a new code')).toBeTruthy()
        expect(screen.getByText('That code ran out. Get a new one.')).toBeTruthy()
    })

    it("still sends Grok to xAI's page", async () => {
        await render(<DeviceCodeSignIn provider="grok" {...waiting} />)
        expect(screen.getByTestId('grok-code')).toBeTruthy()
        expect(screen.getByText('Open xAI')).toBeTruthy()
    })
})

describe('the Microsoft 365 Copilot sign-in of the app', () => {
    const base = { expired: false, error: null, onGetCode: jest.fn(), ending: { kind: 'reconnect' as const }, onBack: jest.fn() }

    it('shows the code to type on Microsoft once it is handed out', async () => {
        await render(<DeviceCodeSignIn provider="microsoft" {...base} phase="waiting" pending={{ userCode: 'DN5S3DFRX', verificationUrl: 'https://login.microsoft.com/device' }} />)
        expect(screen.getByText('DN5S3DFRX')).toBeTruthy()
        expect(screen.getByText('Open Microsoft')).toBeTruthy()
    })

    it('offers a new code and says why the last one did not go through', async () => {
        await render(<DeviceCodeSignIn provider="microsoft" {...base} phase="idle" pending={null} expired error="The sign-in was declined on Microsoft. Start it again to connect Microsoft 365 Copilot." />)
        expect(screen.getByText('The sign-in was declined on Microsoft. Start it again to connect Microsoft 365 Copilot.')).toBeTruthy()
        expect(screen.getByText('Get a new code')).toBeTruthy()
    })
})
