import { Logo } from '../logo/Logo'

// Who signs a message of the team: the app's own icon, square where a person is round and a coworker is a buddy.
export function SystemMark({ className }: { className?: string }) {
    return <Logo aria-hidden size="sm" className={className} />
}
