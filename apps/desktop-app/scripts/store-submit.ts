// Sends the Windows version the release just published to the Microsoft Store, through the Store's
// submission API for EXE apps: each package of the listing (one per architecture) gets the versioned
// URL of its installer, then the submission goes to certification. The listing itself, its texts, its
// languages and the silent install switch (`/S`) are set once by hand in Partner Center and kept as
// they are. Certification can take more than a day: the script stops once the submission is sent.
//
//   MS_STORE_TENANT_ID, MS_STORE_CLIENT_ID, MS_STORE_CLIENT_SECRET   the Entra app with the Manager role
//   MS_STORE_SELLER_ID, MS_STORE_PRODUCT_ID                          the seller account, the app's listing
//   node --experimental-strip-types scripts/store-submit.ts <version> <feed url> [executable name]
//
// The Store must never see the installer behind a URL change, so it only ever gets the versioned names
// (rerun-1.4.0-win-x64.exe), never the fixed ones /download links to.

const API = 'https://api.store.microsoft.com'
const READY_TIMEOUT_MS = 10 * 60_000
const POLL_MS = 15_000

export type StoreCredentials = { tenantId: string; clientId: string; clientSecret: string; sellerId: string; productId: string }

type StorePackage = { packageId: string; packageUrl: string; architectures?: string[]; [field: string]: unknown }
type StoreError = { code?: string; message?: string; target?: string }
type StoreStatus = { isReady?: boolean; ongoingSubmissionId?: string }
// The Store puts its errors next to `responseData`, never inside it, even when `isSuccess` is true.
type StoreCall = <T = Record<string, unknown>>(method: string, path: string, payload?: unknown) => Promise<{ data: T; errors: StoreError[] }>

type SubmitOptions = {
    version: string
    feedUrl: string
    executableName?: string
    credentials: StoreCredentials
    fetchImpl?: typeof fetch
    sleep?: (ms: number) => Promise<void>
    now?: () => number
}

export function installerUrl(feedUrl: string, executableName: string, version: string, arch: string): string {
    const base = feedUrl.endsWith('/') ? feedUrl.slice(0, -1) : feedUrl
    return `${base}/${executableName}-${version}-win-${arch}.exe`
}

async function storeToken({ tenantId, clientId, clientSecret }: StoreCredentials, fetchImpl: typeof fetch): Promise<string> {
    const response = await fetchImpl(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: `${API}/.default` }),
    })
    const body = (await response.json()) as { access_token?: string; error?: string; error_description?: string }
    if (!response.ok || !body.access_token) throw new Error(`Entra token refused (${response.status}): ${body.error_description ?? body.error ?? 'no token'}`)
    return body.access_token
}

function storeClient(token: string, { sellerId, productId }: StoreCredentials, fetchImpl: typeof fetch): StoreCall {
    return async <T,>(method: string, path: string, payload?: unknown) => {
        const response = await fetchImpl(`${API}/submission/v1/product/${productId}${path}`, {
            method,
            headers: { authorization: `Bearer ${token}`, 'x-seller-account-id': sellerId, 'content-type': 'application/json' },
            body: payload === undefined ? undefined : JSON.stringify(payload),
        })
        const body = (await response.json().catch(() => ({}))) as { isSuccess?: boolean; errors?: StoreError[]; responseData?: T }
        const errors = body.errors ?? []
        if (!response.ok || body.isSuccess === false) {
            const reasons = describeErrors(errors)
            throw new Error(`${method} ${path} failed (${response.status})${reasons ? `: ${reasons}` : ''}`)
        }
        return { data: (body.responseData ?? {}) as T, errors }
    }
}

function describeErrors(errors: StoreError[]): string {
    return errors.map((error) => `${error.code}: ${error.message}`).join('; ')
}

// The rules of PollModuleStatus in microsoft/store-submission, the Store's own GitHub Action.
async function waitUntilReady(call: StoreCall, { sleep, now, commitAgain }: { sleep: (ms: number) => Promise<void>; now: () => number; commitAgain: boolean }) {
    const deadline = now() + READY_TIMEOUT_MS
    let committedAgain = false
    for (;;) {
        const { data: status, errors } = await call<StoreStatus>('GET', '/status')
        if (status.isReady) return
        const blocking = errors.filter((error) => error.target !== 'packages')
        if (blocking.length > 0) throw new Error(`the Store refused the draft: ${describeErrors(blocking)}`)
        const uploadErrors = errors.filter((error) => String(error.code).toLowerCase() === 'packageuploaderror')
        if (uploadErrors.length > 0) {
            if (!commitAgain || committedAgain) throw new Error(`the Store could not take the packages: ${describeErrors(uploadErrors)}`)
            committedAgain = true
            await call('POST', '/packages/commit')
        }
        if (now() > deadline) {
            const ongoing = status.ongoingSubmissionId ? `submission ${status.ongoingSubmissionId} still in certification` : 'no submission in certification'
            throw new Error(`the listing is not ready after ${READY_TIMEOUT_MS / 60_000} min (${ongoing})`)
        }
        await sleep(POLL_MS)
    }
}

export async function submitToStore({
    version,
    feedUrl,
    executableName = 'rerun',
    credentials,
    fetchImpl = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
}: SubmitOptions): Promise<{ submissionId: string; packageUrls: string[] }> {
    const call = storeClient(await storeToken(credentials, fetchImpl), credentials, fetchImpl)

    await waitUntilReady(call, { sleep, now, commitAgain: false })

    const {
        data: { packages = [] },
    } = await call<{ packages?: StorePackage[] }>('GET', '/packages')
    if (packages.length === 0) throw new Error('the listing has no package yet: make its first submission in Partner Center')
    const packageUrls: string[] = []
    for (const storePackage of packages) {
        const arch = String(storePackage.architectures?.[0] ?? '').toLowerCase()
        if (arch !== 'x64' && arch !== 'arm64') throw new Error(`package ${storePackage.packageId} is for ${arch || 'no architecture'}, the release builds x64 and arm64 only`)
        const packageUrl = installerUrl(feedUrl, executableName, version, arch)
        await call('PATCH', `/packages/${storePackage.packageId}`, { ...storePackage, packageUrl })
        packageUrls.push(packageUrl)
    }
    await call('POST', '/packages/commit')
    await waitUntilReady(call, { sleep, now, commitAgain: true })

    const { data: submitted } = await call<{ submissionId?: string; ongoingSubmissionId?: string }>('POST', '/submit')
    const submissionId = submitted.submissionId || submitted.ongoingSubmissionId
    if (!submissionId) throw new Error('the Store took the submission without giving its id')
    return { submissionId, packageUrls }
}

function required(name: string): string {
    const value = process.env[name]?.trim()
    if (!value) throw new Error(`${name} is not set`)
    return value
}

if (process.argv[1]?.endsWith('store-submit.ts')) {
    const [version, feedUrl, executableName] = process.argv.slice(2)
    if (!version || !feedUrl) {
        console.error('usage: node --experimental-strip-types scripts/store-submit.ts <version> <feed url> [executable name]')
        process.exit(2)
    }
    Promise.resolve()
        .then(() => {
            const credentials = {
                tenantId: required('MS_STORE_TENANT_ID'),
                clientId: required('MS_STORE_CLIENT_ID'),
                clientSecret: required('MS_STORE_CLIENT_SECRET'),
                sellerId: required('MS_STORE_SELLER_ID'),
                productId: required('MS_STORE_PRODUCT_ID'),
            }
            return submitToStore({ version, feedUrl, executableName, credentials })
        })
        .then(
            ({ submissionId, packageUrls }) => console.log(`Microsoft Store: ${version} sent to certification (submission ${submissionId}): ${packageUrls.join(' ')}`),
            (error: Error) => {
                console.error(`Microsoft Store: ${error.message}`)
                process.exit(1)
            },
        )
}
