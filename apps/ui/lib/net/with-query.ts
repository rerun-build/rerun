// An address may already carry a query of its own (a provider's sign-in page): it is added to, never repeated.
export function withQuery(url: string, params: URLSearchParams): string {
    return `${url}${url.includes('?') ? '&' : '?'}${params.toString()}`
}
