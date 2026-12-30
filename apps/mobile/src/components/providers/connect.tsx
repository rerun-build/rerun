import type { AiConnectionMethod } from '@rerun/analytics'
import { azureDeploymentNames, claudeTokenIssue, GROK_SLOW_DOWN_STEP_MS, type AddableProvider, type AiConnectionsView, type AntigravitySignInStart, type ClaudeSignInStart, type CodexSignInStart, type GrokSignInPoll, type GrokSignInPollInput, type GrokSignInStart, type MicrosoftSignInStart } from '@rerun/contracts'
import * as Clipboard from 'expo-clipboard'
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'

import { ApiError, type Caller } from '@/api/client'
import { createAiConnection, finishAntigravitySignIn, finishClaudeSignIn, pollCodexSignIn, pollGrokSignIn, pollKimiSignIn, pollMicrosoftSignIn, replaceAiConnectionKey, startAntigravitySignIn, startClaudeSignIn, startCodexSignIn, startGrokSignIn, startKimiSignIn, startMicrosoftSignIn, updateAiConnection } from '@/api/aiConnections'
import { messageOf, useAiConnections } from '@/data/useAiConnections'
import { track } from '@/lib/analytics'
import * as Haptics from '@/lib/haptics'

import { ApiKeyForm } from './ApiKeyForm'
import { googleKeyAction, leave } from './routes'
import { AntigravitySignIn, ChatGptSignIn, ClaudeSignIn, DeviceCodeSignIn, type AntigravityPhase, type ChatGptPhase, type ClaudePhase, type DeviceCodePhase, type DeviceCodeProvider, type SignInEnding } from './PlanSignIn'

// OpenAI refuses the code on its own page while the setting is off, and the app only ever sees the
// wait go on: past this, the wait is more likely that than a slow user.
const STUCK_AFTER_MS = 30_000

type Surface = 'add_provider' | 'reconnect'

function connected(provider: AddableProvider, method: AiConnectionMethod, surface: Surface) {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    track('ai_connection_connected', { provider, method, surface })
}

// Adding a plan ends on its name: the connection already exists, under the suggested one, once the
// sign-in lands. Signing one in again ends where it was opened from.
function useEnding(provider: AddableProvider, connectionId: string | null, reconnect: boolean, view: AiConnectionsView | null, caller: Caller | null): SignInEnding {
    const suggested = view?.addable.find(entry => entry.provider === provider)?.suggestedName ?? ''
    const [name, setName] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const t = useTranslations('mobileProviders.connect')
    if (reconnect) return { kind: 'reconnect' }

    const typed = name ?? suggested
    const done = async () => {
        if (!caller || !connectionId) return
        if (typed.trim() !== suggested) {
            setSaving(true)
            try {
                await updateAiConnection(caller, connectionId, { name: typed.trim() })
            } catch (err) {
                setSaving(false)
                setError(messageOf(err, t('renameFailed')))
                return
            }
        }
        leave()
    }
    return { kind: 'name', name: typed, placeholder: suggested, onName: setName, onDone: done, saving, error }
}

export function ClaudeConnect({ reconnectId }: { reconnectId: string | null }) {
    const { view, caller } = useAiConnections()
    const surface: Surface = reconnectId ? 'reconnect' : 'add_provider'
    const [pkce, setPkce] = useState<ClaudeSignInStart | null>(null)
    const [phase, setPhase] = useState<ClaudePhase>('idle')
    const [code, setCode] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [connectionId, setConnectionId] = useState<string | null>(null)
    const ending = useEnding('claude', connectionId, Boolean(reconnectId), view, caller)
    const t = useTranslations('mobileProviders.connect')
    const tClaude = useTranslations('mobileProviders.claude')

    const open = async () => {
        if (!caller) return
        setError(null)
        try {
            const start = await startClaudeSignIn(caller)
            setPkce(start)
            setPhase('waiting')
            await WebBrowser.openBrowserAsync(start.authorizeUrl)
        } catch {
            setError(t('startFailed'))
            track('ai_connection_failed', { provider: 'claude', method: 'oauth', surface, reason: 'start_failed' })
        }
    }

    // The code Claude shows can only be exchanged by the sign-in that asked for it; with none armed,
    // or for a `claude setup-token` token, the text is stored as a token.
    const submit = async (raw: string) => {
        const text = raw.trim()
        if (!text || !caller || phase === 'checking') return
        const asToken = text.startsWith('sk-ant') || !pkce
        if (asToken) {
            const issue = claudeTokenIssue(text)
            if (issue) {
                setError(tClaude(issue))
                track('ai_connection_failed', { provider: 'claude', method: 'token', surface, reason: 'invalid_token', error: issue })
                return
            }
        }
        setError(null)
        setPhase('checking')
        try {
            const id = asToken ? await storeToken(text) : await finishClaudeSignIn(caller, { code: text, ticket: pkce.ticket, connectionId: reconnectId ?? undefined })
            setCode('')
            setConnectionId(id)
            setPhase('connected')
            connected('claude', asToken ? 'token' : 'oauth', surface)
            if (reconnectId) leave()
        } catch (err) {
            const message = messageOf(err)
            setPhase(pkce ? 'waiting' : 'idle')
            setError(message)
            track('ai_connection_failed', { provider: 'claude', method: asToken ? 'token' : 'oauth', surface, reason: asToken ? 'rejected' : 'oauth_exchange_failed', error: message.slice(0, 200) })
        }
    }

    const storeToken = async (token: string) => {
        if (!caller) throw new Error(t('notSignedIn'))
        if (!reconnectId) return createAiConnection(caller, { provider: 'claude', apiKey: token })
        await replaceAiConnectionKey(caller, reconnectId, token)
        return reconnectId
    }

    const paste = async () => {
        const text = (await Clipboard.getStringAsync().catch(() => '')).trim()
        if (!text) return
        setCode(text)
        submit(text)
    }

    return <ClaudeSignIn phase={phase} error={error} code={code} onCode={setCode} onOpenClaude={open} onPaste={paste} onSubmit={() => submit(code)} ending={ending} onBack={() => leave()} />
}

export function ChatGptConnect({ reconnectId }: { reconnectId: string | null }) {
    const { view, caller } = useAiConnections()
    const surface: Surface = reconnectId ? 'reconnect' : 'add_provider'
    const [pending, setPending] = useState<CodexSignInStart | null>(null)
    const [starting, setStarting] = useState(false)
    const [connectionId, setConnectionId] = useState<string | null>(null)
    const [expired, setExpired] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [startedAt, setStartedAt] = useState(0)
    const [now, setNow] = useState(0)
    const ending = useEnding('codex', connectionId, Boolean(reconnectId), view, caller)
    const reconnectRef = useRef(reconnectId)
    const t = useTranslations('mobileProviders.connect')

    const getCode = async () => {
        if (!caller || starting) return
        setStarting(true)
        setError(null)
        setExpired(false)
        try {
            const next = await startCodexSignIn(caller)
            setPending(next)
            setStartedAt(Date.now())
            setNow(Date.now())
        } catch (err) {
            const message = messageOf(err, t('startFailed'))
            setError(message)
            track('ai_connection_failed', { provider: 'codex', method: 'oauth', surface, reason: 'start_failed', error: message.slice(0, 200) })
        } finally {
            setStarting(false)
        }
    }

    useEffect(() => {
        if (!pending) return
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [pending])

    // Polled until the user approves, the code expires, or the screen goes. A poll that did not reach
    // the hub is tried again on the next tick, like a pending one.
    useEffect(() => {
        if (!pending || !caller) return
        let cancelled = false
        const timer = setInterval(async () => {
            if (Date.now() > pending.expiresAt) {
                clearInterval(timer)
                if (cancelled) return
                setPending(null)
                setExpired(true)
                track('ai_connection_failed', { provider: 'codex', method: 'oauth', surface, reason: 'code_expired' })
                return
            }
            let answer: Awaited<ReturnType<typeof pollCodexSignIn>>
            try {
                answer = await pollCodexSignIn(caller, { ticket: pending.ticket, connectionId: reconnectRef.current ?? undefined })
            } catch (err) {
                if (cancelled || !(err instanceof ApiError && err.status < 500)) return
                clearInterval(timer)
                setPending(null)
                setError(err.message)
                track('ai_connection_failed', { provider: 'codex', method: 'oauth', surface, reason: 'device_auth_failed', error: err.message.slice(0, 200) })
                return
            }
            if (cancelled || answer.status === 'pending') return
            clearInterval(timer)
            setPending(null)
            setConnectionId(answer.connectionId)
            connected('codex', 'oauth', surface)
            if (reconnectRef.current) leave()
        }, pending.pollIntervalMs)
        return () => {
            cancelled = true
            clearInterval(timer)
        }
    }, [pending, caller, surface])

    const phase: ChatGptPhase = connectionId ? 'connected' : pending ? 'waiting' : starting ? 'starting' : 'idle'
    const stuck = expired || (pending !== null && now - startedAt > STUCK_AFTER_MS)

    // The code is what the user types on OpenAI's page, so opening the page puts it on the clipboard.
    const shown = pending ? { userCode: pending.userCode, verificationUrl: pending.verificationUrl } : null
    return <ChatGptSignIn phase={phase} pending={shown} expired={expired} stuck={stuck} error={error} onGetCode={getCode} onOpenVerification={() => pending && Clipboard.setStringAsync(pending.userCode)} ending={ending} onBack={() => leave()} />
}

// `reconnectId` replaces the key of a connection its provider turned away rather than adding one.
// The web's Grok and Kimi sign-ins: a code typed on the provider's page while the hub polls and the
// connection is stored without the app. A refusal of the moment (a hub out of reach) is polled through,
// so an approval given meanwhile still lands, up to this many in a row; the provider's own answers end
// the wait. Only xAI asks to slow down. Microsoft 365 Copilot reads a status of its own: `MicrosoftConnect`.
type PolledDeviceCodeProvider = Exclude<DeviceCodeProvider, 'microsoft'>

const DEVICE_CODE_SIGN_INS: Record<PolledDeviceCodeProvider, { start: (caller: Caller) => Promise<GrokSignInStart>; poll: (caller: Caller, input: GrokSignInPollInput) => Promise<GrokSignInPoll>; finalRefusals: ReadonlySet<string> }> = {
    grok: { start: startGrokSignIn, poll: pollGrokSignIn, finalRefusals: new Set(['grokSignInDenied', 'grokSignInExpired', 'grokSignInNotStored', 'noMachine', 'workspaceRestoring', 'grokNeedsUpdate', 'signInOtherProvider']) },
    kimi: { start: startKimiSignIn, poll: pollKimiSignIn, finalRefusals: new Set(['kimiSignInExpired', 'kimiAccountAlreadyConnected', 'kimiRuntimeUnavailable', 'noMachine', 'workspaceRestoring', 'kimiNeedsUpdate', 'signInOtherProvider']) },
}
const DEVICE_CODE_MAX_FAILED_POLLS = 6

export function DeviceCodeConnect({ provider, reconnectId }: { provider: PolledDeviceCodeProvider; reconnectId: string | null }) {
    const { view, caller } = useAiConnections()
    const surface: Surface = reconnectId ? 'reconnect' : 'add_provider'
    const signIn = DEVICE_CODE_SIGN_INS[provider]
    const [pending, setPending] = useState<GrokSignInStart | null>(null)
    const [starting, setStarting] = useState(false)
    const [connectionId, setConnectionId] = useState<string | null>(null)
    const [expired, setExpired] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const ending = useEnding(provider, connectionId, Boolean(reconnectId), view, caller)
    const reconnectRef = useRef(reconnectId)
    const t = useTranslations('mobileProviders.connect')

    const getCode = async () => {
        if (!caller || starting) return
        setStarting(true)
        setError(null)
        setExpired(false)
        try {
            const next = await signIn.start(caller)
            setPending(next)
            // The code is what the person types on the provider's page: it is on the clipboard as the page opens.
            await Clipboard.setStringAsync(next.userCode).catch(() => undefined)
            WebBrowser.openBrowserAsync(next.verificationUrl)
        } catch (err) {
            const message = messageOf(err, t('startFailed'))
            setError(message)
            track('ai_connection_failed', { provider, method: 'oauth', surface, reason: 'start_failed', error: message.slice(0, 200) })
        } finally {
            setStarting(false)
        }
    }

    // Each poll is armed once the one before has answered: one that stores the connection can outlast
    // the interval, and a second one would play the spent code again and read the sign-in as expired.
    useEffect(() => {
        if (!pending || !caller) return
        let cancelled = false
        let failedInARow = 0
        let interval = pending.pollIntervalMs
        let timer: ReturnType<typeof setTimeout>

        const poll = async () => {
            if (Date.now() > pending.expiresAt) {
                setPending(null)
                setExpired(true)
                track('ai_connection_failed', { provider, method: 'oauth', surface, reason: 'code_expired' })
                return
            }
            let answer: GrokSignInPoll
            try {
                answer = await signIn.poll(caller, { ticket: pending.ticket, connectionId: reconnectRef.current ?? undefined })
            } catch (err) {
                if (cancelled) return
                const final = err instanceof ApiError && err.status < 500 && (err.status === 403 || signIn.finalRefusals.has(err.code ?? ''))
                if (!final && ++failedInARow < DEVICE_CODE_MAX_FAILED_POLLS) {
                    timer = setTimeout(poll, interval)
                    return
                }
                setPending(null)
                setError(messageOf(err, t('startFailed')))
                track('ai_connection_failed', { provider, method: 'oauth', surface, reason: 'device_auth_failed', error: messageOf(err, '').slice(0, 200) })
                return
            }
            if (cancelled) return
            if (answer.status === 'pending') {
                failedInARow = 0
                if (answer.slowDown) interval += GROK_SLOW_DOWN_STEP_MS
                timer = setTimeout(poll, interval)
                return
            }
            setPending(null)
            setConnectionId(answer.connectionId)
            connected(provider, 'oauth', surface)
            if (reconnectRef.current) leave()
        }

        timer = setTimeout(poll, interval)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [pending, caller, surface, t, provider, signIn])

    const phase: DeviceCodePhase = connectionId ? 'connected' : pending ? 'waiting' : starting ? 'starting' : 'idle'
    const shown = pending ? { userCode: pending.userCode, verificationUrl: pending.verificationUrl } : null
    return <DeviceCodeSignIn provider={provider} phase={phase} pending={shown} expired={expired} error={error} onGetCode={getCode} ending={ending} onBack={() => leave()} />
}

// A refusal after which the code can only go to a new link: the machine has let the sign-in go.
const ANTIGRAVITY_LINK_ENDED: ReadonlySet<string> = new Set(['antigravitySignInExpired', 'antigravityCodeRefused'])

export function AntigravityConnect({ reconnectId }: { reconnectId: string | null }) {
    const { view, caller } = useAiConnections()
    const surface: Surface = reconnectId ? 'reconnect' : 'add_provider'
    const [session, setSession] = useState<AntigravitySignInStart | null>(null)
    const [phase, setPhase] = useState<AntigravityPhase>('idle')
    const [code, setCode] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [connectionId, setConnectionId] = useState<string | null>(null)
    const ending = useEnding('antigravity', connectionId, Boolean(reconnectId), view, caller)
    const t = useTranslations('mobileProviders.connect')

    // The link ends with the machine's session: the screen asks for a new one rather than send a dead code.
    useEffect(() => {
        if (!session) return
        const timer = setTimeout(() => {
            setSession(null)
            setPhase(current => (current === 'connected' ? current : 'expired'))
        }, Math.max(session.expiresAt - Date.now(), 0))
        return () => clearTimeout(timer)
    }, [session])

    // Each link holds a sign-in on the machine: a second tap while one is asked for starts none.
    const opening = useRef(false)
    const open = async () => {
        if (!caller || opening.current) return
        opening.current = true
        setError(null)
        try {
            const start = await startAntigravitySignIn(caller)
            setSession(start)
            setPhase('waiting')
            await WebBrowser.openBrowserAsync(start.verificationUrl)
        } catch (err) {
            const message = messageOf(err, t('startFailed'))
            setError(message)
            track('ai_connection_failed', { provider: 'antigravity', method: 'oauth', surface, reason: 'start_failed', error: message.slice(0, 200) })
        } finally {
            opening.current = false
        }
    }

    const submit = async (raw: string) => {
        const text = raw.trim()
        if (!text || !caller || !session || phase === 'checking') return
        setError(null)
        setPhase('checking')
        try {
            const id = await finishAntigravitySignIn(caller, { ticket: session.ticket, code: text, ...(reconnectId ? { connectionId: reconnectId } : {}) })
            setCode('')
            setSession(null)
            setConnectionId(id)
            setPhase('connected')
            connected('antigravity', 'oauth', surface)
            if (reconnectId) leave()
        } catch (err) {
            const message = messageOf(err)
            const ended = err instanceof ApiError && ANTIGRAVITY_LINK_ENDED.has(err.code ?? '')
            if (ended) setSession(null)
            setPhase(ended ? 'expired' : 'waiting')
            setError(message)
            track('ai_connection_failed', { provider: 'antigravity', method: 'oauth', surface, reason: 'oauth_exchange_failed', error: message.slice(0, 200) })
        }
    }

    const paste = async () => {
        const text = (await Clipboard.getStringAsync().catch(() => '')).trim()
        if (!text) return
        setCode(text)
        submit(text)
    }

    return <AntigravitySignIn phase={phase} error={error} code={code} onCode={setCode} onOpenGoogle={open} onUseKey={googleKeyAction(view, 'replace')} onPaste={paste} onSubmit={() => submit(code)} ending={ending} onBack={() => leave()} />
}

// A Microsoft sign-in Microsoft or the hub refused, after which only a new code helps.
const MICROSOFT_FINAL_REFUSALS: ReadonlySet<string> = new Set(['microsoftSignInExpired', 'microsoftCodeRefused', 'microsoftCodeBlocked', 'microsoftSignInDenied', 'microsoftAccountAlreadyConnected', 'microsoftNeedsUpdate', 'signInOtherProvider', 'noMachine', 'workspaceRestoring'])
// The machine's `failed` status carries one of its own codes; it reads in the person's language here.
const MICROSOFT_STATUS_REFUSAL = { declined: 'microsoftSignInDenied', code_blocked: 'microsoftCodeBlocked', account_already_connected: 'microsoftAccountAlreadyConnected', expired: 'microsoftSignInExpired', code_refused: 'microsoftCodeRefused' } as const
const MICROSOFT_MAX_FAILED_POLLS = 6

export function MicrosoftConnect({ reconnectId }: { reconnectId: string | null }) {
    const { view, caller } = useAiConnections()
    const surface: Surface = reconnectId ? 'reconnect' : 'add_provider'
    const [pending, setPending] = useState<MicrosoftSignInStart | null>(null)
    const [starting, setStarting] = useState(false)
    const [connectionId, setConnectionId] = useState<string | null>(null)
    const [expired, setExpired] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const ending = useEnding('microsoft', connectionId, Boolean(reconnectId), view, caller)
    const t = useTranslations('mobileProviders.connect')
    const tErrors = useTranslations('errors')

    const getCode = async () => {
        if (!caller || starting) return
        setStarting(true)
        setError(null)
        setExpired(false)
        try {
            const next = await startMicrosoftSignIn(caller, reconnectId ?? undefined)
            setPending(next)
            // The code is what the person types on Microsoft's page: it is on the clipboard as the page opens.
            await Clipboard.setStringAsync(next.userCode).catch(() => undefined)
            WebBrowser.openBrowserAsync(next.verificationUrl)
        } catch (err) {
            const message = messageOf(err, t('startFailed'))
            setError(message)
            track('ai_connection_failed', { provider: 'microsoft', method: 'oauth', surface, reason: 'start_failed', error: message.slice(0, 200) })
        } finally {
            setStarting(false)
        }
    }

    // Each poll is armed once the one before has answered: the one that makes the connection can outlast
    // the interval, and a second one would read the sign-in as expired.
    useEffect(() => {
        if (!pending || !caller) return
        let cancelled = false
        let failedInARow = 0
        let timer: ReturnType<typeof setTimeout>

        const poll = async () => {
            if (Date.now() > pending.expiresAt) {
                setPending(null)
                setExpired(true)
                track('ai_connection_failed', { provider: 'microsoft', method: 'oauth', surface, reason: 'code_expired' })
                return
            }
            let status: Awaited<ReturnType<typeof pollMicrosoftSignIn>>
            try {
                status = await pollMicrosoftSignIn(caller, pending.ticket)
            } catch (err) {
                if (cancelled) return
                const final = err instanceof ApiError && err.status < 500 && (err.status === 403 || MICROSOFT_FINAL_REFUSALS.has(err.code ?? ''))
                if (!final && ++failedInARow < MICROSOFT_MAX_FAILED_POLLS) {
                    timer = setTimeout(poll, pending.pollIntervalMs)
                    return
                }
                setPending(null)
                setError(messageOf(err, t('startFailed')))
                track('ai_connection_failed', { provider: 'microsoft', method: 'oauth', surface, reason: 'device_auth_failed', error: messageOf(err, '').slice(0, 200) })
                return
            }
            if (cancelled) return
            if (status.state === 'connected' && status.connectionId) {
                setPending(null)
                setConnectionId(status.connectionId)
                connected('microsoft', 'oauth', surface)
                if (reconnectId) leave()
                return
            }
            if (status.state === 'failed') {
                const key = status.error ?? ''
                const code = key in MICROSOFT_STATUS_REFUSAL ? MICROSOFT_STATUS_REFUSAL[key as keyof typeof MICROSOFT_STATUS_REFUSAL] : 'microsoftCodeRefused'
                setPending(null)
                if (code === 'microsoftSignInExpired') setExpired(true)
                else setError(tErrors(code))
                track('ai_connection_failed', { provider: 'microsoft', method: 'oauth', surface, reason: 'oauth_exchange_failed', error: status.error ?? undefined })
                return
            }
            failedInARow = 0
            timer = setTimeout(poll, pending.pollIntervalMs)
        }

        timer = setTimeout(poll, pending.pollIntervalMs)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [pending, caller, surface, reconnectId, t, tErrors])

    const phase: DeviceCodePhase = connectionId ? 'connected' : pending ? 'waiting' : starting ? 'starting' : 'idle'
    const shown = pending ? { userCode: pending.userCode, verificationUrl: pending.verificationUrl } : null
    return <DeviceCodeSignIn provider="microsoft" phase={phase} pending={shown} expired={expired} error={error} onGetCode={getCode} ending={ending} onBack={() => leave()} />
}

export function ApiKeyConnect({ provider, reconnectId = null }: { provider: Exclude<AddableProvider, 'claude' | 'codex' | 'grok' | 'antigravity' | 'kimi' | 'microsoft'>; reconnectId?: string | null }) {
    const { view, caller } = useAiConnections()
    const entry = view?.addable.find(candidate => candidate.provider === provider)
    const [name, setName] = useState<string | null>(null)
    const [apiKey, setApiKey] = useState('')
    const [baseUrl, setBaseUrl] = useState('')
    // Null until a custom endpoint turns out not to list its models: the form then asks which one to run.
    // An Azure resource always needs its deployments named: its key cannot list them.
    const [modelId, setModelId] = useState<string | null>(provider === 'azure' && !reconnectId ? '' : null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const t = useTranslations('mobileProviders.connect')
    if (!entry) return null

    const connect = async () => {
        if (!caller) return
        setBusy(true)
        setError(null)
        try {
            if (reconnectId) await replaceAiConnectionKey(caller, reconnectId, apiKey.trim())
            else await createAiConnection(caller, { provider, apiKey: apiKey.trim() || undefined, name: (name ?? entry.suggestedName).trim(), baseUrl: (provider === 'openrouter' || provider === 'custom' || provider === 'azure') && baseUrl.trim() ? baseUrl.trim() : undefined, models: modelId?.trim() ? (provider === 'azure' ? azureDeploymentNames(modelId) : [modelId.trim()]) : undefined })
            connected(provider, 'api_key', reconnectId ? 'reconnect' : 'add_provider')
            leave()
        } catch (err) {
            const message = messageOf(err, t('createFailed'))
            if (err instanceof ApiError && err.code === 'customNotListed') setModelId(current => current ?? '')
            setError(message)
            track('ai_connection_failed', { provider, method: 'api_key', surface: reconnectId ? 'reconnect' : 'add_provider', reason: 'rejected', error: message.slice(0, 200) })
        } finally {
            setBusy(false)
        }
    }

    return <ApiKeyForm entry={entry} name={name ?? entry.suggestedName} onName={setName} apiKey={apiKey} onApiKey={setApiKey} baseUrl={baseUrl} onBaseUrl={setBaseUrl} model={modelId === null ? undefined : { value: modelId, onChange: setModelId }} reconnect={reconnectId !== null} busy={busy} error={error} onConnect={connect} onBack={() => leave()} />
}
