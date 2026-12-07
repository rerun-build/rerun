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
