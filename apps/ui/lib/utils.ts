export { cn } from "@rerun/ui/cn"

export function sanitizeIdentifier(value: string, opts: { allowHyphen?: boolean } = {}): string {
  const allowed = opts.allowHyphen ? 'a-z0-9_-' : 'a-z0-9_'
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(new RegExp(`[^${allowed}]`, 'g'), '_')
    .replace(/^(\d)/, '_$1')
    .replace(/__+/g, '_')
}

// The same entries, in any order.
export function sameEntries(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every(entry => b.includes(entry))
}
