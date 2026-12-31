// The request a server function runs in: `vi.mock('next/headers', () => import('@/test/request'))`.
const request = { headers: new Headers(), cookies: new Map<string, string>() }

export function withRequest({ headers = {}, cookies = {} }: { headers?: Record<string, string>; cookies?: Record<string, string> } = {}): void {
    request.headers = new Headers(headers)
    request.cookies = new Map(Object.entries(cookies))
}

export const headers = async () => request.headers

export const cookies = async () => ({
    get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined),
    getAll: () => [...request.cookies].map(([name, value]) => ({ name, value })),
    has: (name: string) => request.cookies.has(name),
})
