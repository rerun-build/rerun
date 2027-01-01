import { redirect } from 'next/navigation'

import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'

export default function ConsoleHome() {
    redirect(CONSOLE_SECTIONS.workspaces!)
}
