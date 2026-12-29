import { brainConfirmSectionsSchema, brainItemMetaPatchSchema, brainPageResponseSchema, brainProposalResponseSchema, brainProposalsListSchema, brainRevertRequestSchema, brainRevisionContentSchema } from './brain.js'
import {
    brainOverviewSchema,
    brainPageSaveSchema,
    brainProposalDecisionSchema,
    brainPublishedListSchema,
    brainSeedRequestSchema,
    brainSkillAudienceRequestSchema,
    brainSkillShareRequestSchema,
    brainSkillsViewSchema,
    brainSkillViewSchema,
    brainSkillWriteSchema,
    shareableSkillsSchema,
    sharedFilesQuerySchema,
    sharedFilesSchema,
    sharedTableQuerySchema,
    sharedTablesSchema,
} from './brain-app.js'
import { brainAccessDirectorySchema, brainPageAccessRequestSchema } from './brain-access.js'
import { engineDbRowsSchema } from './engine-data.js'
import { hubEndpoint, hubErrorSchema, type HubEndpoint } from './hub-endpoint.js'
import { brainSkillJoinLockUpdateSchema, brainSkillRevisionContentSchema, brainSkillRevisionsListSchema, brainSkillUpdateSchema } from './skill.js'

// The Brain screen of the app: the web's Brain, read and written through the same actions. Spread into
// `mobileApi`, where its entries keep their place in the contract.
export const brainMobileApi = {
    revertBrainPage: hubEndpoint({ method: 'POST', path: '/api/v1/brain/pages/{slug}/revert', body: brainRevertRequestSchema, response: 'none', errors: { 409: hubErrorSchema } }),
    getBrain: hubEndpoint({ method: 'GET', path: '/api/v1/brain', response: brainOverviewSchema }),
    seedBrain: hubEndpoint({ method: 'POST', path: '/api/v1/brain/seed', body: brainSeedRequestSchema, response: 'none', errors: { 400: hubErrorSchema } }),
    getBrainPage: hubEndpoint({ method: 'GET', path: '/api/v1/brain/pages/{slug}', response: brainPageResponseSchema, errors: { 404: hubErrorSchema } }),
    saveBrainPage: hubEndpoint({ method: 'PUT', path: '/api/v1/brain/pages/{slug}', body: brainPageSaveSchema, response: brainPageResponseSchema, errors: { 409: hubErrorSchema } }),
    deleteBrainPage: hubEndpoint({ method: 'DELETE', path: '/api/v1/brain/pages/{slug}', response: 'none' }),
    setBrainPageMeta: hubEndpoint({ method: 'PATCH', path: '/api/v1/brain/pages/{slug}/meta', body: brainItemMetaPatchSchema, response: brainPageResponseSchema }),
    setBrainPageAccess: hubEndpoint({ method: 'PUT', path: '/api/v1/brain/pages/{slug}/access', body: brainPageAccessRequestSchema, response: brainPageResponseSchema, errors: { 400: hubErrorSchema } }),
    getBrainAccessDirectory: hubEndpoint({ method: 'GET', path: '/api/v1/brain/access-directory', response: brainAccessDirectorySchema }),
    confirmBrainSections: hubEndpoint({ method: 'POST', path: '/api/v1/brain/pages/{slug}/confirm', body: brainConfirmSectionsSchema, response: brainPageResponseSchema }),
    getBrainRevision: hubEndpoint({ method: 'GET', path: '/api/v1/brain/pages/{slug}/revisions/{revisionId}', response: brainRevisionContentSchema, errors: { 404: hubErrorSchema } }),
    // Every page the person may read, one Markdown file each, as a ZIP.
    exportBrainPages: hubEndpoint({ method: 'GET', path: '/api/v1/brain/export', response: 'bytes', errors: { 409: hubErrorSchema } }),
    listBrainProposals: hubEndpoint({ method: 'GET', path: '/api/v1/brain/proposals', response: brainProposalsListSchema }),
    decideBrainProposal: hubEndpoint({ method: 'POST', path: '/api/v1/brain/proposals/{id}', body: brainProposalDecisionSchema, response: brainProposalResponseSchema }),
    listBrainPublished: hubEndpoint({ method: 'GET', path: '/api/v1/brain/published', response: brainPublishedListSchema }),
    listBrainSkills: hubEndpoint({ method: 'GET', path: '/api/v1/brain/skills', response: brainSkillsViewSchema }),
    createBrainSkill: hubEndpoint({ method: 'POST', path: '/api/v1/brain/skills', body: brainSkillWriteSchema, response: brainSkillViewSchema }),
    updateBrainSkill: hubEndpoint({ method: 'PATCH', path: '/api/v1/brain/skills/{slug}', body: brainSkillUpdateSchema, response: brainSkillViewSchema }),
    deleteBrainSkill: hubEndpoint({ method: 'DELETE', path: '/api/v1/brain/skills/{slug}', response: 'none' }),
    setBrainSkillAudience: hubEndpoint({ method: 'PUT', path: '/api/v1/brain/skills/{slug}/audience', body: brainSkillAudienceRequestSchema, response: brainSkillViewSchema }),
    setBrainSkillJoinLock: hubEndpoint({ method: 'PUT', path: '/api/v1/brain/skills/{slug}/join-lock', body: brainSkillJoinLockUpdateSchema, response: brainSkillViewSchema }),
    listBrainSkillRevisions: hubEndpoint({ method: 'GET', path: '/api/v1/brain/skills/{slug}/revisions', response: brainSkillRevisionsListSchema, errors: { 404: hubErrorSchema } }),
    getBrainSkillRevision: hubEndpoint({ method: 'GET', path: '/api/v1/brain/skills/{slug}/revisions/{revisionId}', response: brainSkillRevisionContentSchema, errors: { 404: hubErrorSchema } }),
    revertBrainSkill: hubEndpoint({ method: 'POST', path: '/api/v1/brain/skills/{slug}/revert', body: brainRevertRequestSchema, response: brainSkillViewSchema, errors: { 409: hubErrorSchema } }),
    listShareableSkills: hubEndpoint({ method: 'GET', path: '/api/v1/brain/shareable-skills', response: shareableSkillsSchema }),
    shareSkillToBrain: hubEndpoint({ method: 'POST', path: '/api/v1/brain/skill-shares', body: brainSkillShareRequestSchema, response: brainSkillViewSchema }),
    listSharedFiles: hubEndpoint({ method: 'GET', path: '/api/v1/brain/files', query: sharedFilesQuerySchema, response: sharedFilesSchema }),
    listSharedTables: hubEndpoint({ method: 'GET', path: '/api/v1/brain/tables', response: sharedTablesSchema }),
    readSharedTable: hubEndpoint({ method: 'GET', path: '/api/v1/brain/tables/{table}', query: sharedTableQuerySchema, response: engineDbRowsSchema, errors: { 404: hubErrorSchema } }),
} satisfies Record<string, HubEndpoint>
