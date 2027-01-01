import { useConsole } from '../ConsoleProvider'

// Where its people open their workspace, null while the organization has no address of its own.
export function useAppHost(): string | null {
    const { appUrl } = useConsole().brand
    return appUrl ? new URL(appUrl).host : null
}
