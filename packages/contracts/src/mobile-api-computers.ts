import { hubEndpoint, hubErrorSchema } from './hub-endpoint.js'
import { computerApprovalsPatchSchema, computerApprovalsSchema, computerJobQuerySchema, computerJobViewSchema, computersListQuerySchema, computersListSchema, terminalSocketSchema } from './mobile-computers.js'
import { computerAdminSchema, remoteAdminChangeSchema } from './remote-admin.js'
import { remoteComputerRuleSchema } from './remote-computer.js'
import { terminalTargetSchema } from './remote-terminal.js'

// The entries of `mobileApi` for the linked computers, their jobs and the terminals, spread there in place:
// same rules as the registry.
export const computerEndpoints = {
    listComputers: hubEndpoint({ method: 'GET', path: '/api/v1/computers', query: computersListQuerySchema, response: computersListSchema }),
    allowOnComputer: hubEndpoint({ method: 'POST', path: '/api/v1/computers/{id}/rules', body: remoteComputerRuleSchema, response: 'none' }),
    getComputerApprovals: hubEndpoint({ method: 'GET', path: '/api/v1/computers/{id}', response: computerApprovalsSchema }),
    setComputerAdmin: hubEndpoint({ method: 'PUT', path: '/api/v1/computers/{id}/admin', body: remoteAdminChangeSchema, response: computerAdminSchema }),
    updateComputerApprovals: hubEndpoint({ method: 'PATCH', path: '/api/v1/computers/{id}', body: computerApprovalsPatchSchema, response: computerApprovalsSchema }),
    getComputerJob: hubEndpoint({ method: 'GET', path: '/api/v1/computer-jobs/{id}', query: computerJobQuerySchema, response: computerJobViewSchema }),
    stopComputerJob: hubEndpoint({ method: 'DELETE', path: '/api/v1/computer-jobs/{id}', query: computerJobQuerySchema, response: 'none' }),
    // 403 and 404: asking again gives the same answer. Anything else may pass.
    openTerminal: hubEndpoint({ method: 'POST', path: '/api/v1/terminal', body: terminalTargetSchema, response: terminalSocketSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
}
