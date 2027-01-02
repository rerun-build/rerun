export const MASK = '••••••'

// An API or a page that echoes a secret back would hand it to the coworker: never in a result.
export function redact(text: string, secrets: string[]): string {
    return secrets.filter(secret => secret.length >= 3).reduce((out, secret) => out.split(secret).join(MASK), text)
}
