import { isWhiteLabel, type Brand } from '@rerun/contracts'
import { APP_URL, notificationUrl } from '@/lib/app-url'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'

// Where a link written for someone else to open leads: the app of the brand it is sent for.
export function brandAppUrl(brand: Brand): string {
    return brand.appUrl ?? APP_URL
}

// A white-label app serves several workspaces of the organization: the link names the one to open.
export function brandNotificationUrl(notificationId: string, workspaceId: number, brand: Brand): string {
    const url = notificationUrl(notificationId, brandAppUrl(brand))
    return isWhiteLabel(brand) ? `${url}&${WORKSPACE_PARAM}=${workspaceId}` : url
}
