import {
    matchOrganizationRoute,
    ORGANIZATION_API_BASE,
    ORGANIZATION_OPERATION_NAMES,
    operationArgumentKeys,
    organizationApi,
    organizationOperationOfTool,
    organizationToolInput,
    organizationToolName,
} from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('the registry of the organization API', () => {
    it('declares every parameter of a path, and no other', () => {
        for (const name of ORGANIZATION_OPERATION_NAMES) {
            const op = organizationApi[name]
            const inPath = [...op.route.matchAll(/\{(\w+)\}/g)].map(found => found[1]).sort()
            const declared = Object.keys('params' in op && op.params ? op.params : {}).sort()
            expect(declared, name).toEqual(inPath)
        }
    })

    it('serves each path and method once, under the base of the API', () => {
        const routes = ORGANIZATION_OPERATION_NAMES.map(name => `${organizationApi[name].method} ${organizationApi[name].route}`)
        expect(new Set(routes).size).toBe(routes.length)
        for (const name of ORGANIZATION_OPERATION_NAMES) expect(organizationApi[name].path).toBe(`${ORGANIZATION_API_BASE}${organizationApi[name].route}`)
    })

    it('answers 204 when there is nothing to answer, unless a status is named', () => {
        expect(organizationApi.deleteWorkspace.status).toBe(204)
        expect(organizationApi.getWorkspace.status).toBe(200)
        expect(organizationApi.createWorkspace.status).toBe(201)
    })
})

describe('matchOrganizationRoute', () => {
    it('names the operation and reads its path parameters', () => {
        expect(matchOrganizationRoute('GET', '/workspaces')).toEqual({ name: 'listWorkspaces', params: {} })
        expect(matchOrganizationRoute('GET', '/workspaces/42')).toEqual({ name: 'getWorkspace', params: { workspaceId: '42' } })
        expect(matchOrganizationRoute('GET', '/workspaces/42/boxes/b1/members')).toEqual({ name: 'listBoxMembers', params: { workspaceId: '42', boxId: 'b1' } })
        expect(matchOrganizationRoute('POST', '/workspaces/42/credit/take-back')).toEqual({ name: 'takeBackCredit', params: { workspaceId: '42' } })
    })

    it('takes a trailing slash and decodes a parameter', () => {
        expect(matchOrganizationRoute('GET', '/organization/')).toEqual({ name: 'getOrganization', params: {} })
        expect(matchOrganizationRoute('POST', '/workspaces/7/tools/list%5Fskills')).toEqual({ name: 'runWorkspaceTool', params: { workspaceId: '7', tool: 'list_skills' } })
    })

    it('lists the methods a path takes when it is called with another one', () => {
        expect(matchOrganizationRoute('PUT', '/workspaces/42')).toEqual({ name: null, allowed: ['GET', 'PATCH', 'DELETE'] })
        expect(matchOrganizationRoute('DELETE', '/organization')).toEqual({ name: null, allowed: ['GET'] })
    })

    it('finds nothing at a path no operation has, nor across a slash', () => {
        expect(matchOrganizationRoute('GET', '/nowhere')).toEqual({ name: null, allowed: [] })
        expect(matchOrganizationRoute('GET', '/workspaces/1/2')).toEqual({ name: null, allowed: [] })
        expect(matchOrganizationRoute('GET', '/workspaces/42/extra/boxes')).toEqual({ name: null, allowed: [] })
    })

    it('refuses a parameter that does not decode, instead of throwing', () => {
        expect(matchOrganizationRoute('GET', '/workspaces/%E0%A4%A')).toEqual({ name: null, allowed: [] })
    })
})

describe('the MCP tool of an operation', () => {
    it('is the snake case of its name, and leads back to it', () => {
        expect(organizationToolName('createWorkspace')).toBe('create_workspace')
        expect(organizationToolName('getOrganization')).toBe('get_organization')
        for (const name of ORGANIZATION_OPERATION_NAMES) {
            expect(organizationToolName(name)).toMatch(/^[a-z][a-z0-9_]*$/)
            expect(organizationOperationOfTool(organizationToolName(name))).toBe(name)
        }
        expect(organizationOperationOfTool('createWorkspace')).toBeNull()
        expect(organizationOperationOfTool('nothing')).toBeNull()
    })

    it('reads the parameters, the query and the body in one object', () => {
        expect(Object.keys(organizationToolInput(organizationApi.deleteWorkspace).shape).sort()).toEqual(['confirm', 'workspaceId'])
        expect(Object.keys(organizationToolInput(organizationApi.updateWorkspaceMember).shape).sort()).toEqual(['boxScope', 'role', 'roleId', 'userId', 'workspaceId'])
        expect(Object.keys(organizationToolInput(organizationApi.getOrganization).shape)).toEqual([])
        expect(organizationToolInput(organizationApi.getWorkspace).parse({ workspaceId: '5' })).toEqual({ workspaceId: 5 })
    })

    it('passes the other arguments through only where the body takes any', () => {
        expect(organizationToolInput(organizationApi.createCoworker).parse({ workspaceId: 5, name: 'Ada', soul: 'Helps' })).toEqual({ workspaceId: 5, name: 'Ada', soul: 'Helps' })
        expect(organizationToolInput(organizationApi.renameBox).parse({ workspaceId: 5, boxId: '00000000-0000-4000-8000-000000000001', name: 'Sales', extra: true })).not.toHaveProperty('extra')
    })

    it('tells the arguments that are not the body', () => {
        expect(operationArgumentKeys(organizationApi.deleteWorkspace)).toEqual(new Set(['workspaceId', 'confirm']))
        expect(operationArgumentKeys(organizationApi.resendWorkspaceInvitation)).toEqual(new Set(['workspaceId', 'invitationId', 'notify']))
        expect(operationArgumentKeys(organizationApi.createWorkspace)).toEqual(new Set())
    })
})
