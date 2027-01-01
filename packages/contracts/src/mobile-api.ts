import { z } from 'zod'

import { addonsAnswerSchema, addonsQuerySchema, setAddonCoworkerSchema, setAddonEventsSchema } from './addons.js'
import { featureRequestSendSchema } from './chat-hitl-feature.js'
import { hubForemanSideQuestionRequestSchema, hubSideQuestionRequestSchema, sideQuestionErrorSchema, sideQuestionReplySchema } from './chat-side-question.js'
import { antigravitySignInFinishInputSchema, antigravitySignInStartSchema } from './antigravity.js'
import { microsoftSignInPollInputSchema, microsoftSignInStartInputSchema, microsoftSignInStartSchema, microsoftSignInStatusSchema } from './microsoft.js'
import { agentKeysListSchema, createCoworkerSchema, createdCoworkerSchema, updateAgentKeysSchema, updateCoworkerSchema } from './agent.js'
import { accountDeletionStatusSchema, appSessionSchema, backupCodeRequestSchema, deleteAccountRequestSchema, emailCodePreparedSchema, emailCodeRequestSchema, passkeyAloneSignInRequestSchema, passwordResetRequestSchema, passwordResetSchema, passwordSignInRequestSchema, passkeyOptionsSchema, passkeySignInRequestSchema, phoneCodeRequestSchema, phoneCodeSentSchema, phoneSignInRequestSchema, raisedSessionSchema, signInRefusalSchema } from './app-auth.js'
import { agentViewSchema, boardAgentSchema, boxSchema, coworkerEmailLevelPatchSchema, coworkerEmailViewSchema, workspaceSummarySchema } from './board.js'
import { coworkerAddressAvailabilitySchema, coworkerAddressQuerySchema } from './coworker-address.js'
import { clientConfigSchema } from './client.js'
import { machineHealthViewSchema, machineRestartRequestSchema, machineSaturationViewSchema } from './health.js'
import { healthDataViewSchema, sendHealthDaysSchema, setHealthSharingSchema } from './health-data.js'
import { planNudgeRecordSchema, planNudgeStateSchema } from './plan-nudge.js'
import { markWhatsNewSeenSchema, whatsNewFeedSchema, whatsNewQuerySchema } from './whats-new.js'
import { referralViewSchema } from './referral.js'
import { agentShareLinkRequestSchema, agentShareLinkSchema, agentSharePlanSchema, teamShareLinkRequestSchema } from './agent-share.js'
import { coworkerShareCardQuerySchema, coworkerSharedSchema, coworkerShareViewSchema } from './coworker-share.js'
import { rewindCardQuerySchema, rewindSharedSchema, rewindViewSchema } from './rewind.js'
import { freeMachineStorageRequestSchema, machineStorageQuerySchema, machineStorageViewSchema } from './storage.js'
import { coworkerDomainViewSchema } from './coworker-domain.js'
import {
    agentModelsSchema,
    aiConnectionCreatedSchema,
    aiConnectionsViewSchema,
    connectionUsageSchema,
    modelPinInputSchema,
    modelPinsSchema,
    createAiConnectionInputSchema,
    replaceAiConnectionKeyInputSchema,
    setAgentModelSchema,
    setAgentSmartRoutingSchema,
    updateConnectionSchema,
    workspaceDefaultInputSchema,
} from './connection.js'
import {
    claudeSignInFinishInputSchema,
    claudeSignInStartSchema,
    codexSignInPollInputSchema,
    codexSignInPollSchema,
    codexSignInStartSchema,
    grokSignInPollInputSchema,
    grokSignInPollSchema,
    grokSignInStartSchema,
    kimiSignInPollInputSchema,
    kimiSignInPollSchema,
    kimiSignInStartSchema,
} from './connection-sign-in.js'
import { activeRunSchema, agentConversationsOverviewSchema, conversationHitSchema, conversationListQuerySchema, conversationMessageSchema, conversationPageQuerySchema, conversationPageSchema, conversationDecisionSchema, conversationReplyResultSchema, conversationReplySchema, conversationSchema, forkedConversationSchema, inboxSchema, markHandledSchema, renameConversationSchema, sessionKindSchema, workspaceConversationsQuerySchema, workspaceConversationsSchema } from './conversation.js'
import { conversationPinInputSchema, conversationPinsSchema } from './conversation-pins.js'
import { desktopSocketRequestSchema, desktopSocketSchema, takeoverRequestSchema, takeoverResultSchema } from './desktop.js'
import { coworkerStickerSchema, stickerIconSchema } from './coworker-look.js'
import { savedCoworkerLookSchema, stickerIconPageQuerySchema, stickerIconPageSchema, stickerPictureSchema } from './sticker-catalog.js'
import { coworkerFilesSchema } from './file.js'
import { libraryTemplateSummarySchema, templateInstallOutcomeSchema, templateInstallRequestSchema } from './template-library.js'
import { coworkerTableQuerySchema, coworkerTableSchema } from './engine-data.js'
import {
    checkinPointsResponseSchema,
    foremanEngineConversationSchema,
    foremanEngineFilesSchema,
    foremanEngineMessagesSchema,
    foremanIndustryRequestSchema,
    foremanIndustryResultSchema,
    foremanIntakeSchema,
    foremanSecretAnswerSchema,
    foremanSecretAnsweredSchema,
    foremanStateSchema,
    foremanTrialResultSchema,
} from './foreman.js'
import { hubEndpoint, hubErrorSchema, type HubEndpoint, type HubPage } from './hub-endpoint.js'
import { threadSheetEndpoints } from './mobile-api-threads.js'
import { workspaceVaultEndpoints } from './mobile-api-vault.js'
import { meetingActionSchema, meetingSchema } from './meeting.js'
import { brainMobileApi } from './mobile-api-brain.js'
import { devicePushRequestSchema, devicePushSchema, deviceTokenSchema, meSchema, memberProfileSchema } from './me.js'
import { inboxMentionSchema, mentionMemberSchema } from './member-mentions.js'
import { messageFeedbackDetailsRequestSchema, messageFeedbackEntrySchema, messageFeedbackRateRequestSchema, messageFeedbackScopeSchema } from './message-feedback.js'
import { messageReactionsSchema, setMessageReactionSchema } from './message-reactions.js'
import { notificationPrefsPatchSchema, notificationPrefsSchema } from './notifications.js'
import { invitationAcceptedSchema, memberInviteInputSchema, memberInviteSchema, onboardingAppsInputSchema, onboardingEngineSchema, onboardingStateSchema } from './onboarding.js'
import { changeOpenChatsSchema, openChatsSchema } from './open-chats.js'
import { newBoxSchema } from './organization-api-schemas.js'
import {
    paidAppCheckpointRequestSchema,
    paidAppConnectOutcomeSchema,
    paidAppConnectRequestSchema,
    paidAppNewCodeSchema,
    paidAppRefusalSchema,
    paidAppViewSchema,
    slackCoworkerAddedSchema,
    slackWorkspaceRequestSchema,
    slackWorkspaceSchema,
    teamsCoworkerAddedSchema,
    teamsSetupSchema,
    telegramBotAddedSchema,
    telegramBotRequestSchema,
    whatsappRoutingSchema,
    whatsappSenderAgentRequestSchema,
    whatsappSenderRouteRequestSchema,
    whatsappUnlistedRouteSchema,
} from './paid-app.js'
import { paidDataAlwaysAllowSchema } from './paid-data.js'
import { makePublishedPublicSchema, publishedLinkChangedSchema, publishedLinkReadSchema, publishedPageOpenSchema } from './published.js'
import { remoteAccessModeSchema, remoteComputerRuleSchema, remoteComputerSettingsPatchSchema, remoteCoworkerApprovalSchema } from './remote-computer.js'
import { routineDetailSchema, routineRunSchema, routinesViewSchema, updateRoutineSchema } from './routine.js'
import { connectTargetSchema, installedServiceSchema, installResultSchema, installServiceInputSchema, mcpServerViewSchema, resolvedServiceSchema, resolveServicesInputSchema, serviceSearchQuerySchema, serviceSearchResultSchema, signInClaimSchema } from './service.js'
import { sessionSourceSchema } from './session.js'
import { storeBillingSchema, storePurchaseRequestSchema, storePurchaseResultSchema, storeWebCheckoutQuerySchema, storeWebCheckoutSchema } from './store-billing.js'
import { routineOfferDecidedSchema, routineOfferDecideRequestSchema, routineOfferReadSchema } from './routine-offer.js'
import { conversationRoutineRunsSchema } from './routine-runs.js'
import { skillProposalDecideRequestSchema, skillProposalSchema, skillProposalsListSchema } from './skill-proposal.js'
import { skillSummariesViewSchema } from './skill.js'
import { systemMessageSchema } from './system-messages.js'
import { attachVaultAccountInputSchema, coworkerVaultAccountsSchema } from './vault.js'
import { voiceCallSchema } from './voice-call.js'

// The bodies and queries of the calls that had no schema of their own: the hub read them by hand, or
// declared them in its route file, and the app sent an object literal.

export const conversationSearchQuerySchema = z.object({ q: z.string().max(200).default(''), agentId: z.string().optional() })

export const messageFeedbackQuerySchema = z.object({ scope: messageFeedbackScopeSchema.default('agent') })

// keepOpen=1 when the person hands the browser back to the run that asked for it: the window stays on
// the coworker's screen. Without it (skipped, or a browser opened by hand), the window closes.
export const takeoverFinishQuerySchema = z.object({ keepOpen: z.literal('1').optional() })

export const computerSummarySchema = z.object({ id: z.string(), name: z.string(), handle: z.string(), status: z.enum(['online', 'busy', 'paused', 'offline']) })
export type ComputerSummary = z.infer<typeof computerSummarySchema>

// `canLink`: Computers is open to the caller, who may link one from the desktop app. Left out by
// the hubs before it: read as "only when one is linked".
export const computersListSchema = z.object({ computers: z.array(computerSummarySchema), canLink: z.boolean().optional() })

// The approval modes of the coworkers on one computer, which the app sets. `settings` is null while
// the workspace machine does not answer.
export const computerApprovalsSchema = z.object({
    id: z.string(),
    name: z.string(),
    handle: z.string(),
    canManage: z.boolean(),
    settings: z.object({ mode: remoteAccessModeSchema, coworkers: z.array(remoteCoworkerApprovalSchema), askAlways: z.array(z.string()) }).nullable(),
})
export type ComputerApprovals = z.infer<typeof computerApprovalsSchema>

export const computerApprovalsPatchSchema = remoteComputerSettingsPatchSchema.pick({ coworkers: true, askAlways: true })
export type ComputerApprovalsPatch = z.infer<typeof computerApprovalsPatchSchema>

export const messageFeedbackListSchema = z.object({ feedback: z.array(messageFeedbackEntrySchema) })

export const messageFeedbackRatedSchema = z.object({ id: z.string() })

export const skillProposalDecidedSchema = z.object({ proposal: skillProposalSchema })

// A send carries only the new message's text: the engine keeps the conversation. `general` opens the
// coworker's main conversation when no `sessionId` names it yet; `queued` says the text waited
// behind a run, for the hub to retry the engine rather than drop it.
export const hubChatRequestSchema = z.object({
    agentId: z.string().min(1),
    sessionId: z.string().optional(),
    text: z.string(),
    kind: sessionKindSchema.optional(),
    queued: z.boolean().optional(),
    connectionId: z.string().optional(),
    model: z.string().optional(),
    source: sessionSourceSchema.optional(),
    // The message this one replaces with everything after it (an edited message, a reply asked
    // again), by the id the transcript gives it. 409 `engine_outdated` on a machine that predates it.
    replaceFrom: z.string().optional(),
    // The card this message answers, by its tool call id: 409 `request_already_answered` when the
    // conversation no longer waits on it.
    answering: z.string().optional(),
    // A turn of a voice call.
    call: voiceCallSchema.optional(),
    // This phone can share its health data: a coworker may then show the card that asks for it.
    healthCard: z.boolean().optional(),
})

export const chatResumeQuerySchema = z.object({ agentId: z.string(), runId: z.string() })

export const hubForemanChatRequestSchema = z.object({
    sessionId: z.string().min(1),
    text: z.string().min(1),
    kind: sessionKindSchema.optional(),
    queued: z.boolean().optional(),
    connectionId: z.string().optional(),
    model: z.string().optional(),
    call: voiceCallSchema.optional(),
    healthCard: z.boolean().optional(),
})

// `paged=1`: only the last turns of the transcript, and the `olderCursor` of the turns above them.
export const foremanConversationQuerySchema = z.object({ sessionId: z.string().optional(), paged: z.literal('1').optional() })

// Without a session id, General or null. With one, that conversation, or its bare transcript when it
// cannot be read.
export const foremanConversationReplySchema = z.union([foremanEngineConversationSchema, foremanEngineMessagesSchema])

export const foremanStopQuerySchema = z.object({ sessionId: z.string().optional(), runId: z.string().optional() })

export const agentFileUploadQuerySchema = z.object({ agentId: z.string().optional(), scope: z.literal('shared').optional(), name: z.string(), size: z.string(), dir: z.string().optional() })

export const foremanFileUploadQuerySchema = z.object({ sessionId: z.string(), name: z.string(), size: z.string(), dir: z.string().optional() })

export const fileUploadedSchema = z.object({ path: z.string() })

export const agentFileQuerySchema = z.object({ agentId: z.string().optional(), scope: z.literal('shared').optional(), path: z.string() })

export const foremanFileQuerySchema = z.object({ sessionId: z.string(), path: z.string() })

export const transcribeQuerySchema = z.object({ format: z.string() })

export const transcriptionSchema = z.object({ text: z.string() })

// A call names itself to the hub when it starts and when it hangs up. `token` signs the sentences the
// call asks to hear, so each one skips checking the caller; null on a hub with nothing to sign with,
// where the sentences carry the caller's headers instead. `speech: false`: the hub holds no voice,
// the phone speaks with its own.
export const callRequestSchema = z.object({ agentId: z.string().min(1), callId: voiceCallSchema.shape.id })
export const startedCallSchema = z.object({ token: z.string().nullable(), speech: z.boolean() })
export const endedCallSchema = z.object({ closed: z.boolean() })

export const SPEAK_MAX_CHARS = 600

// Why a sentence is read out loud: a call, a reply asked for, a reply read as it arrives, a voice tried
// in the settings.
export const SPEAK_REASONS = ['call', 'read', 'auto_read', 'preview'] as const
export type SpeakReason = (typeof SPEAK_REASONS)[number]

// One sentence of a call or of a reply, read out loud. `voice` is an id of CALL_VOICES, `lang` the
// app's locale, `prev` what the voice said just before, so the sentence keeps its intonation. `src`
// counts what the voice costs; a build older than it sends none.
export const speakQuerySchema = z.object({ token: z.string().optional(), text: z.string().min(1).max(SPEAK_MAX_CHARS), voice: z.string(), lang: z.string(), prev: z.string().optional(), src: z.enum(SPEAK_REASONS).optional() })

const accountDeletionRefusalSchema = z.looseObject({ error: z.string(), reason: z.string().optional(), blockers: z.array(z.object({ workspaceId: z.number(), name: z.string() })).optional() })

const noPlanSchema = z.looseObject({ error: z.string(), reason: z.string().optional() })

// A 400 is a refusal with its reason, or a body the hub could not read at all: the app tells the two
// apart by the reason.
const signInFailureSchema = z.looseObject({ error: z.string(), reason: z.string().optional(), retryAfterSeconds: z.number().optional() })

const SIGN_IN_REFUSALS = { 400: signInFailureSchema, 422: signInRefusalSchema, 429: signInRefusalSchema, 503: signInRefusalSchema } as const

const NO_PLAN = { 403: noPlanSchema } as const

const CHAT_HEADERS = ['X-Session-Id', 'X-Run-Id'] as const

// A side question that got no answer names why (`SIDE_QUESTION_ERRORS`), for the app to say it.
const SIDE_QUESTION_REFUSALS = { 402: sideQuestionErrorSchema, 404: sideQuestionErrorSchema, 409: sideQuestionErrorSchema, 429: sideQuestionErrorSchema, 502: sideQuestionErrorSchema } as const

// Every call the mobile app makes to the hub, from every build still allowed to run. Add to it; never
// change what an entry accepts or answers in a way a shipped build cannot read: the contract in
// apps/mobile/api-contract and its check refuse it.
export const mobileApi = {
    getClientConfig: hubEndpoint({ method: 'GET', path: '/api/v1/client', response: clientConfigSchema }),

    sendPhoneCode: hubEndpoint({ method: 'POST', path: '/api/v1/auth/phone/code', body: phoneCodeRequestSchema, response: phoneCodeSentSchema, errors: SIGN_IN_REFUSALS }),
    signInWithPhone: hubEndpoint({ method: 'POST', path: '/api/v1/auth/phone/session', body: phoneSignInRequestSchema, response: appSessionSchema, errors: SIGN_IN_REFUSALS }),
    sendEmailCode: hubEndpoint({ method: 'POST', path: '/api/v1/auth/email/code', body: emailCodeRequestSchema, response: emailCodePreparedSchema, errors: SIGN_IN_REFUSALS }),
    bootstrap: hubEndpoint({ method: 'POST', path: '/api/v1/bootstrap', response: meSchema, errors: { 403: hubErrorSchema } }),
    spendBackupCode: hubEndpoint({ method: 'POST', path: '/api/v1/auth/two-step/backup-code', body: backupCodeRequestSchema, response: raisedSessionSchema, errors: { 400: hubErrorSchema, 401: hubErrorSchema, 429: hubErrorSchema } }),
    passkeyOptions: hubEndpoint({ method: 'POST', path: '/api/v1/auth/two-step/passkey/options', response: passkeyOptionsSchema, errors: { 401: hubErrorSchema } }),
    signInWithPasskey: hubEndpoint({ method: 'POST', path: '/api/v1/auth/two-step/passkey', body: passkeySignInRequestSchema, response: raisedSessionSchema, errors: { 400: hubErrorSchema, 401: hubErrorSchema, 429: hubErrorSchema } }),
    passkeyAloneOptions: hubEndpoint({ method: 'POST', path: '/api/v1/auth/passkey/options', response: passkeyOptionsSchema }),
    signInWithPasskeyAlone: hubEndpoint({ method: 'POST', path: '/api/v1/auth/passkey/session', body: passkeyAloneSignInRequestSchema, response: raisedSessionSchema, errors: { 400: hubErrorSchema, 429: hubErrorSchema } }),
    signInWithPassword: hubEndpoint({ method: 'POST', path: '/api/v1/auth/password/session', body: passwordSignInRequestSchema, response: raisedSessionSchema, errors: SIGN_IN_REFUSALS }),
    resetPassword: hubEndpoint({ method: 'POST', path: '/api/v1/auth/password/reset', body: passwordResetRequestSchema, response: passwordResetSchema, errors: SIGN_IN_REFUSALS }),

    getMe: hubEndpoint({ method: 'GET', path: '/api/v1/me', response: meSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    listWorkspaces: hubEndpoint({ method: 'GET', path: '/api/v1/workspaces', response: z.array(workspaceSummarySchema) }),
    getAccountDeletion: hubEndpoint({ method: 'GET', path: '/api/v1/me/account', response: accountDeletionStatusSchema }),
    deleteAccount: hubEndpoint({ method: 'DELETE', path: '/api/v1/me/account', body: deleteAccountRequestSchema, response: 'none', errors: { 403: accountDeletionRefusalSchema, 409: accountDeletionRefusalSchema } }),
    getNotificationPrefs: hubEndpoint({ method: 'GET', path: '/api/v1/me/notifications', response: notificationPrefsSchema }),
    updateNotificationPrefs: hubEndpoint({ method: 'PATCH', path: '/api/v1/me/notifications', body: notificationPrefsPatchSchema, response: notificationPrefsSchema }),
    // The health data of the person's phone their coworkers read (`HealthDataView`). 409 where `available` is false.
    getHealthData: hubEndpoint({ method: 'GET', path: '/api/v1/me/health-data', response: healthDataViewSchema }),
    shareHealthData: hubEndpoint({ method: 'PUT', path: '/api/v1/me/health-data', body: setHealthSharingSchema, response: healthDataViewSchema, errors: { 409: hubErrorSchema } }),
    stopSharingHealthData: hubEndpoint({ method: 'DELETE', path: '/api/v1/me/health-data', response: healthDataViewSchema, errors: { 409: hubErrorSchema } }),
    sendHealthDays: hubEndpoint({ method: 'POST', path: '/api/v1/me/health-data/days', body: sendHealthDaysSchema, response: healthDataViewSchema, errors: { 409: hubErrorSchema } }),
    registerDevice: hubEndpoint({ method: 'POST', path: '/api/v1/me/devices', body: deviceTokenSchema, response: 'none' }),
    unregisterDevice: hubEndpoint({ method: 'DELETE', path: '/api/v1/me/devices', body: deviceTokenSchema, response: 'none' }),
    // The builds that turn push on one workspace at a time: the older ones keep `registerDevice`, every workspace.
    syncDevicePush: hubEndpoint({ method: 'POST', path: '/api/v1/me/devices/push', body: devicePushRequestSchema, response: devicePushSchema }),
    listMembers: hubEndpoint({ method: 'GET', path: '/api/v1/members', response: z.array(memberProfileSchema) }),
    // 409: the address is already a member, or the workspace has no seat left for it.
    inviteMember: hubEndpoint({ method: 'POST', path: '/api/v1/members/invites', body: memberInviteInputSchema, response: memberInviteSchema, errors: { 409: hubErrorSchema } }),
    // An invitation's link opened on the phone, for whoever is signed in: 403 for another address, 404 not
    // found here, 409 already used or no seat left, 410 expired.
    acceptInvitation: hubEndpoint({ method: 'POST', path: '/api/v1/invitations/{token}/accept', response: invitationAcceptedSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema, 409: hubErrorSchema, 410: hubErrorSchema } }),
    // The banner of the Home when the machine of the workspace is saturated, out of memory or its disk fills up.
    getMachineHealth: hubEndpoint({ method: 'GET', path: '/api/v1/machine', response: machineHealthViewSchema }),
    // Restarts the machine on the latest engine, runs in progress included (whoever manages the machine). 409:
    // the update could not be started.
    updateMachine: hubEndpoint({ method: 'POST', path: '/api/v1/machine/update', response: 'none', errors: { 403: hubErrorSchema, 409: hubErrorSchema } }),
    // Restarts the machine, at once or when its work ends (whoever manages the machine), and cancels that
    // wait. 409: it cannot restart now.
    restartMachine: hubEndpoint({ method: 'POST', path: '/api/v1/machine/restart', body: machineRestartRequestSchema, response: 'none', errors: { 403: hubErrorSchema, 409: hubErrorSchema } }),
    cancelMachineRestart: hubEndpoint({ method: 'DELETE', path: '/api/v1/machine/restart', response: 'none', errors: { 403: hubErrorSchema } }),
    // The yearly Rewind of the workspace, its card as a picture, and its public page.
    getRewind: hubEndpoint({ method: 'GET', path: '/api/v1/rewind', response: rewindViewSchema }),
    getRewindCard: hubEndpoint({ method: 'GET', path: '/api/v1/rewind/card', query: rewindCardQuerySchema, response: 'bytes', errors: { 404: hubErrorSchema } }),
    shareRewind: hubEndpoint({ method: 'POST', path: '/api/v1/rewind/share', response: rewindSharedSchema, errors: { 404: hubErrorSchema } }),
    // The template library, and installing one in a Box. 422: no plan, a managed workspace paused, or a
    // template that is no longer offered; 403: the Box does not let the caller create coworkers.
    listTemplates: hubEndpoint({ method: 'GET', path: '/api/v1/templates', response: z.array(libraryTemplateSummarySchema) }),
    installTemplate: hubEndpoint({ method: 'POST', path: '/api/v1/templates/{slug}/install', body: templateInstallRequestSchema, response: templateInstallOutcomeSchema, errors: { 403: hubErrorSchema, 422: hubErrorSchema } }),
    unshareRewind: hubEndpoint({ method: 'DELETE', path: '/api/v1/rewind/share', response: 'none' }),
    // The reminder of the Home when the machine was saturated long enough in the last 24 hours.
    getMachineSaturation: hubEndpoint({ method: 'GET', path: '/api/v1/machine/saturation', response: machineSaturationViewSchema }),
    // The Storage screen: what fills the disk of the machine, and freeing a file, a cache or the logs (an admin).
    getMachineStorage: hubEndpoint({ method: 'GET', path: '/api/v1/machine/storage', query: machineStorageQuerySchema, response: machineStorageViewSchema }),
    freeMachineStorage: hubEndpoint({ method: 'POST', path: '/api/v1/machine/storage/free', body: freeMachineStorageRequestSchema, response: machineStorageViewSchema, errors: { 403: hubErrorSchema } }),
    // The Email page of the settings, read only (an admin): the domain the coworkers' addresses are on and
    // each address. 404 where no workspace has a domain of its own: an organization's, a self-hosted install.
    getCoworkerDomain: hubEndpoint({ method: 'GET', path: '/api/v1/coworker-domain', response: coworkerDomainViewSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),

    listAgents: hubEndpoint({ method: 'GET', path: '/api/v1/agents', response: z.array(boardAgentSchema) }),
    createAgent: hubEndpoint({ method: 'POST', path: '/api/v1/agents', body: createCoworkerSchema, response: createdCoworkerSchema }),
    // Whether a new coworker's address is still free while it is typed, and else which are.
    checkCoworkerAddress: hubEndpoint({ method: 'GET', path: '/api/v1/coworker-email/availability', query: coworkerAddressQuerySchema, response: coworkerAddressAvailabilitySchema }),
    getConversationsOverview: hubEndpoint({ method: 'GET', path: '/api/v1/agents/conversations', response: agentConversationsOverviewSchema }),
    listBoxes: hubEndpoint({ method: 'GET', path: '/api/v1/boxes', response: z.array(boxSchema) }),
    // An empty Box placed on the board as the web places it, its creator able to manage it: 422 when the workspace has no machine to run it.
    createBox: hubEndpoint({ method: 'POST', path: '/api/v1/boxes', body: newBoxSchema, response: boxSchema, errors: { 422: hubErrorSchema } }),
    // The icon a coworker's sticker names, in the pack of the install: 404 for a name it does not know.
    getStickerIcon: hubEndpoint({ method: 'GET', path: '/api/v1/sticker-icons/{name}', response: stickerIconSchema, errors: { 404: hubErrorSchema } }),
    // The icons a sticker is picked from, a page at a time, the popular ones first or the ones `q` finds.
    listStickerIcons: hubEndpoint({ method: 'GET', path: '/api/v1/sticker-icons', query: stickerIconPageQuerySchema, response: stickerIconPageSchema }),
    // A picture picked for a sticker, shrunk by the hub: 422 for one it cannot read or that stays too detailed.
    shrinkStickerPicture: hubEndpoint({ method: 'POST', path: '/api/v1/sticker-pictures', body: stickerPictureSchema, response: coworkerStickerSchema, errors: { 422: hubErrorSchema } }),

    getAgent: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}', response: agentViewSchema }),
    renameAgent: hubEndpoint({ method: 'PATCH', path: '/api/v1/agents/{id}', body: updateCoworkerSchema, response: 'none' }),
    // The look as it is saved, never adapted to an older build: what the appearance editor starts from.
    getAgentLook: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/look', response: savedCoworkerLookSchema }),
    deleteAgent: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}', response: 'none' }),
    // « Clear the error »: the coworker's conversations in error go back to rest, those waiting on someone stay.
    clearCoworkerErrors: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/clear-error', response: 'none' }),
    // The coworker's share cards and its public page: what the sheet shows, a card as a picture, making the
    // page public (its numbers frozen as they are), and taking it down.
    getCoworkerShare: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/share', response: coworkerShareViewSchema, errors: { 404: hubErrorSchema } }),
    getCoworkerShareCard: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/share/card', query: coworkerShareCardQuerySchema, response: 'bytes', errors: { 404: hubErrorSchema } }),
    shareCoworker: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/share', response: coworkerSharedSchema, errors: { 404: hubErrorSchema } }),
    unshareCoworker: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/share', response: 'none', errors: { 404: hubErrorSchema } }),
    // « Send the coworker »: what a copy of it would carry, then the link that hands that copy to one person.
    // 403 for a member who may not share it, who keeps its stats.
    planCoworkerCopy: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/copy', response: agentSharePlanSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    createCoworkerCopyLink: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/copy', body: agentShareLinkRequestSchema, response: agentShareLinkSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    // Several coworkers behind one link: 403 as soon as one of them is not the person's to share.
    createTeamCopyLink: hubEndpoint({ method: 'POST', path: '/api/v1/coworker-copies', body: teamShareLinkRequestSchema, response: agentShareLinkSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    // The coworker's own email address, the Chief of Staff's under `foreman`: null when the install sends no mail.
    getAgentEmail: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/email', response: coworkerEmailViewSchema }),
    // What a mail to it may do, and a fresh address in place of its own, by whoever manages it: 403 for
    // anyone else, 404 for a coworker without an address.
    updateAgentEmailLevel: hubEndpoint({ method: 'PATCH', path: '/api/v1/agents/{id}/email', body: coworkerEmailLevelPatchSchema, response: coworkerEmailViewSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    newAgentEmailAddress: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/email/address', response: coworkerEmailViewSchema, errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    listAgentFiles: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/files', response: coworkerFilesSchema }),
    // The first rows of a table the coworker keeps, or of the Box database with `scope: 'shared'`: 404 for a table it does not have.
    readAgentTable: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/tables/{table}', query: coworkerTableQuerySchema, response: coworkerTableSchema, errors: { 404: hubErrorSchema } }),
    // A call the coworker was sent into, followed live by its chat card: 404 once the meeting is gone.
    getMeeting: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/meetings/{meetingId}', response: meetingSchema, errors: { 404: hubErrorSchema } }),
    actOnMeeting: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/meetings/{meetingId}', body: meetingActionSchema, response: meetingSchema, errors: { 404: hubErrorSchema } }),
    listAgentServices: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/services', response: z.array(installedServiceSchema) }),
    listAgentRoutines: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/routines', response: routinesViewSchema }),
    // One routine as the phone edits it: 404 for one the coworker does not have.
    getAgentRoutine: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/routines/{kind}/{slug}', response: routineDetailSchema, errors: { 404: hubErrorSchema } }),
    // Named before it could change more than the switch: a build older than RER-1297 sends `enabled` alone.
    setAgentRoutineEnabled: hubEndpoint({ method: 'PATCH', path: '/api/v1/agents/{id}/routines/{kind}/{slug}', body: updateRoutineSchema, response: 'none' }),
    deleteAgentRoutine: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/routines/{kind}/{slug}', response: 'none' }),
    runAgentRoutine: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/routines/{kind}/{slug}/run', response: routineRunSchema }),
    listAgentSkills: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/skills', response: skillSummariesViewSchema }),
    // The members a conversation of this coworker can mention, the ones its Box is closed to included.
    listMentionMembers: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/mention-members', response: z.array(mentionMemberSchema) }),
    getAgentModels: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/models', response: agentModelsSchema }),
    setAgentModel: hubEndpoint({ method: 'PUT', path: '/api/v1/agents/{id}/model', body: setAgentModelSchema, response: 'none' }),
    // Smart routing on or off for this coworker; `getAgentModels` says whether the workspace offers it.
    setAgentSmartRouting: hubEndpoint({ method: 'PUT', path: '/api/v1/agents/{id}/smart-routing', body: setAgentSmartRoutingSchema, response: 'none' }),
    getAgentKeys: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/keys', response: agentKeysListSchema }),
    updateAgentKeys: hubEndpoint({ method: 'PUT', path: '/api/v1/agents/{id}/keys', body: updateAgentKeysSchema, response: agentKeysListSchema }),
    setPaidDataAlwaysAllow: hubEndpoint({ method: 'PUT', path: '/api/v1/agents/{id}/paid-data', body: paidDataAlwaysAllowSchema, response: 'none' }),
    listAgentConversations: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/conversations', query: conversationListQuerySchema, response: z.array(conversationSchema) }),
    ...threadSheetEndpoints,
    getOpenChats: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/open-chats', response: openChatsSchema }),
    changeOpenChats: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/open-chats', body: changeOpenChatsSchema, response: openChatsSchema }),
    cancelSubRun: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/runs/{runId}/tasks/{taskId}/cancel', response: 'none' }),
    openDesktop: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/desktop', body: desktopSocketRequestSchema, response: desktopSocketSchema }),
    startTakeover: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/desktop/takeover', body: takeoverRequestSchema, response: 'none' }),
    finishTakeover: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/desktop/takeover', query: takeoverFinishQuerySchema, response: takeoverResultSchema }),

    // The servers the coworker holds outside the catalog and the Vault, one it registered itself included.
    listAgentMcpServers: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/mcp', response: z.array(mcpServerViewSchema) }),
    getMcpServer: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/mcp/{name}', response: mcpServerViewSchema }),
    // Removes the server and the token it signed in with. 404 for a server of an app, or one it does not have.
    removeMcpServer: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/mcp/{name}', response: 'none', errors: { 404: hubErrorSchema } }),
    connectMcpServer: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/mcp/{name}/connect', response: connectTargetSchema }),
    claimMcpSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/mcp/{name}/authorized', body: signInClaimSchema, response: 'none' }),
    // The catalog an app is added from, each app marked when the coworker already has it.
    searchServices: hubEndpoint({ method: 'GET', path: '/api/v1/services', query: serviceSearchQuerySchema, response: z.array(serviceSearchResultSchema) }),
    resolveServices: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/services/resolve', body: resolveServicesInputSchema, response: z.array(resolvedServiceSchema) }),
    getService: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/services/{slug}', response: resolvedServiceSchema }),
    installService: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/services/{slug}/install', body: installServiceInputSchema, response: installResultSchema }),
    connectService: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/services/{slug}/connect', response: connectTargetSchema }),
    // Takes the app from the coworker: its connection is revoked, or, lent by the Vault, it goes back there.
    uninstallService: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/services/{slug}', response: 'none' }),
    claimServiceSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/services/{slug}/authorized', body: signInClaimSchema, response: 'none' }),
    listVaultAccounts: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/vault', response: coworkerVaultAccountsSchema }),
    lendVaultAccount: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/vault', body: attachVaultAccountInputSchema, response: 'none' }),
    ...workspaceVaultEndpoints,
    // Settings › Add-ons: the seven of them, who uses each and what wakes them. The accounts themselves are
    // connected through the paid apps below and the Vault. The Chief of Staff's id is `foreman`.
    getAddons: hubEndpoint({ method: 'GET', path: '/api/v1/addons', query: addonsQuerySchema, response: addonsAnswerSchema }),
    setAddonCoworker: hubEndpoint({ method: 'PUT', path: '/api/v1/addons/{addon}/coworkers/{id}', body: setAddonCoworkerSchema, response: 'none', errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    setAddonEvents: hubEndpoint({ method: 'PUT', path: '/api/v1/addons/{addon}/coworkers/{id}/events', body: setAddonEventsSchema, response: 'none', errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    // The paid apps (LinkedIn Pro, WhatsApp Pro, Slack, Telegram): the workspace's accounts and
    // what it may connect next, a sign-in and its steps, who answers on a WhatsApp number, the customer's
    // Slack or Microsoft 365, a coworker's Telegram bot, and the coworkers an account is lent to. A slot to buy goes through the store (postStorePurchase).
    getPaidApp: hubEndpoint({ method: 'GET', path: '/api/v1/apps/{app}', response: paidAppViewSchema, errors: { 422: paidAppRefusalSchema } }),
    connectPaidAppAccount: hubEndpoint({ method: 'POST', path: '/api/v1/apps/{app}/connections', body: paidAppConnectRequestSchema, response: paidAppConnectOutcomeSchema, errors: { 422: paidAppRefusalSchema } }),
    disconnectPaidAppAccount: hubEndpoint({ method: 'DELETE', path: '/api/v1/apps/{app}/connections/{id}', response: 'none', errors: { 422: paidAppRefusalSchema } }),
    checkPaidAppSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/apps/{app}/connections/{id}/checkpoint', body: paidAppCheckpointRequestSchema, response: paidAppConnectOutcomeSchema, errors: { 422: paidAppRefusalSchema } }),
    cancelPaidAppSignIn: hubEndpoint({ method: 'DELETE', path: '/api/v1/apps/{app}/connections/{id}/checkpoint', response: 'none' }),
    resendPaidAppCode: hubEndpoint({ method: 'POST', path: '/api/v1/apps/{app}/connections/{id}/code', response: paidAppNewCodeSchema, errors: { 422: paidAppRefusalSchema } }),
    getWhatsappRouting: hubEndpoint({ method: 'GET', path: '/api/v1/apps/{app}/connections/{id}/routing', response: whatsappRoutingSchema }),
    setWhatsappUnlisted: hubEndpoint({ method: 'PUT', path: '/api/v1/apps/{app}/connections/{id}/routing', body: whatsappUnlistedRouteSchema, response: whatsappRoutingSchema }),
    addWhatsappSender: hubEndpoint({ method: 'POST', path: '/api/v1/apps/{app}/connections/{id}/routing/senders', body: whatsappSenderRouteRequestSchema, response: whatsappRoutingSchema, errors: { 422: paidAppRefusalSchema } }),
    setWhatsappSenderAgent: hubEndpoint({ method: 'PATCH', path: '/api/v1/apps/{app}/connections/{id}/routing/senders/{routeId}', body: whatsappSenderAgentRequestSchema, response: whatsappRoutingSchema }),
    removeWhatsappSender: hubEndpoint({ method: 'DELETE', path: '/api/v1/apps/{app}/connections/{id}/routing/senders/{routeId}', response: whatsappRoutingSchema }),
    connectSlackWorkspace: hubEndpoint({ method: 'POST', path: '/api/v1/apps/{app}/workspace', body: slackWorkspaceRequestSchema, response: slackWorkspaceSchema, errors: { 422: paidAppRefusalSchema } }),
    addCoworkerToSlack: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/apps/{app}', response: slackCoworkerAddedSchema, errors: { 422: paidAppRefusalSchema } }),
    addTelegramBot: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/apps/{app}/bot', body: telegramBotRequestSchema, response: telegramBotAddedSchema, errors: { 422: paidAppRefusalSchema } }),
    getTeamsSetup: hubEndpoint({ method: 'GET', path: '/api/v1/apps/{app}/organization', response: teamsSetupSchema, errors: { 422: paidAppRefusalSchema } }),
    // Takes every coworker out of Teams, then forgets the organization.
    disconnectTeams: hubEndpoint({ method: 'DELETE', path: '/api/v1/apps/{app}/organization', response: 'none', errors: { 422: paidAppRefusalSchema } }),
    addCoworkerToTeams: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/apps/{app}/presence', response: teamsCoworkerAddedSchema, errors: { 422: paidAppRefusalSchema } }),
    lendPaidAppAccount: hubEndpoint({ method: 'PUT', path: '/api/v1/agents/{id}/apps/{app}/connections/{connectionId}', response: 'none', errors: { 422: paidAppRefusalSchema } }),
    takeBackPaidAppAccount: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/apps/{app}/connections/{connectionId}', response: 'none' }),

    // 304: the transcript the app holds, named by the ETag it sent back, has not changed.
    getConversationMessages: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/messages', response: z.array(conversationMessageSchema), emptyStatus: 304, headers: ['ETag'] }),
    // A page of the conversation: its last turns, the turns before a message, or what follows one. 404
    // when the message named is gone; `TRANSCRIPT_UPDATED_AT_HEADER` as on the whole transcript.
    getConversationPage: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/page', query: conversationPageQuerySchema, response: conversationPageSchema, errors: { 404: hubErrorSchema } }),
    getActiveRun: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/active-run', response: activeRunSchema }),
    // A message of the conversation, by the id the transcript gives it: a reply goes whole. 409 while a
    // reply is running, or when the machine of the workspace predates message edits.
    deleteConversationMessage: hubEndpoint({ method: 'DELETE', path: '/api/v1/conversations/{id}/messages/{messageId}', response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // A new thread of the same coworker that opens on a copy of the message; the conversation stays as
    // it is. 404 when the message has nothing to copy, 409 when the machine of the workspace predates it.
    forkConversationMessage: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/messages/{messageId}/fork', response: forkedConversationSchema, errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // The person's emoji on a message, set or taken back; the answer is every reaction the message holds.
    // 404 when the message is not one of the conversation, 409 when the machine of the workspace predates it.
    setMessageReaction: hubEndpoint({ method: 'PUT', path: '/api/v1/conversations/{id}/messages/{messageId}/reactions', body: setMessageReactionSchema, response: messageReactionsSchema, errors: { 400: hubErrorSchema, 404: hubErrorSchema, 409: hubErrorSchema } }),
    // 409 on General, which keeps its name.
    renameConversation: hubEndpoint({ method: 'PATCH', path: '/api/v1/conversations/{id}', body: renameConversationSchema, response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    stopConversation: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/stop', response: 'none' }),
    // Out of every list, its run stopped, and refused any message until restored. 409 on General.
    archiveConversation: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/archive', response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    restoreConversation: hubEndpoint({ method: 'DELETE', path: '/api/v1/conversations/{id}/archive', response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // Its dot comes back for the caller alone, until they open it again or write in it.
    markConversationUnread: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/unread', response: 'none', errors: { 404: hubErrorSchema } }),
    // General starts over empty: the one it was becomes an archived thread. 409 on a thread.
    resetGeneral: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/reset', response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // For good. 409 on General, and when the machine of the workspace predates it.
    deleteConversation: hubEndpoint({ method: 'DELETE', path: '/api/v1/conversations/{id}', response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // A heads-up read, or the error the conversation stopped on once seen: it goes back to rest.
    acknowledgeConversation: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/acknowledge', response: 'none' }),
    // A message held before it ran, run anyway. Null when nothing is left to run: another member ran it or marked it read first.
    runHeldMessage: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/held/run', response: conversationReplyResultSchema, errors: { 403: hubErrorSchema, 409: hubErrorSchema } }),
    // A button under a push: 409 once the card it names is no longer the one waiting, or the coworker is still busy.
    replyToConversation: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/reply', body: conversationReplySchema, response: conversationReplyResultSchema, errors: { 409: hubErrorSchema } }),
    // The buttons a row of « Needs you » answers its request with, when there is a decision to make.
    getConversationDecision: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/decision', response: conversationDecisionSchema }),
    listSkillProposals: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/skill-proposals', response: skillProposalsListSchema }),
    decideSkillProposal: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/skill-proposals', body: skillProposalDecideRequestSchema, response: skillProposalDecidedSchema }),
    // The offer to make the first real mission of a trial a routine, in the conversation it ran in.
    // 409 once it was answered, from this phone or elsewhere.
    getRoutineOffer: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/routine-offer', response: routineOfferReadSchema }),
    decideRoutineOffer: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/routine-offer', body: routineOfferDecideRequestSchema, response: routineOfferDecidedSchema, errors: { 409: hubErrorSchema } }),
    // The runs of the routines that carry on this conversation, to fold those that wrote nothing.
    listConversationRoutineRuns: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/routine-runs', response: conversationRoutineRunsSchema }),
    // The request a coworker or the Chief of Staff drafted for the Rerun team, as the card sends it.
    sendFeatureRequest: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/feature-requests', body: featureRequestSendSchema, response: 'none' }),
    getPublishedLink: hubEndpoint({ method: 'GET', path: '/api/v1/published/{slug}', response: publishedLinkReadSchema }),
    makePublishedLinkPublic: hubEndpoint({ method: 'PATCH', path: '/api/v1/published/{slug}', body: makePublishedPublicSchema, response: publishedLinkChangedSchema }),
    dismissPublishedAccessRequest: hubEndpoint({ method: 'DELETE', path: '/api/v1/published/{slug}/access-request', response: 'none' }),
    openPublishedPage: hubEndpoint({ method: 'GET', path: '/api/v1/published/{slug}/open', response: publishedPageOpenSchema }),
    listMessageFeedback: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/{id}/feedback', query: messageFeedbackQuerySchema, response: messageFeedbackListSchema }),
    rateMessage: hubEndpoint({ method: 'POST', path: '/api/v1/conversations/{id}/feedback', body: messageFeedbackRateRequestSchema, response: messageFeedbackRatedSchema }),
    updateMessageFeedback: hubEndpoint({ method: 'PATCH', path: '/api/v1/feedback/{id}', body: messageFeedbackDetailsRequestSchema, response: 'none' }),
    clearMessageFeedback: hubEndpoint({ method: 'DELETE', path: '/api/v1/feedback/{id}', response: 'none' }),
    listWorkspaceConversations: hubEndpoint({ method: 'GET', path: '/api/v1/conversations', query: workspaceConversationsQuerySchema, response: workspaceConversationsSchema }),
    // Keeps a conversation at the top of that list, for the caller alone.
    setConversationPin: hubEndpoint({ method: 'PUT', path: '/api/v1/conversations/pins', body: conversationPinInputSchema, response: conversationPinsSchema }),
    searchConversations: hubEndpoint({ method: 'GET', path: '/api/v1/conversations/search', query: conversationSearchQuerySchema, response: z.array(conversationHitSchema) }),
    ...brainMobileApi,

    getInbox: hubEndpoint({ method: 'GET', path: '/api/v1/inbox', response: inboxSchema }),
    // The teammates' mentions waiting for the caller, which the inbox lists among what needs them.
    listInboxMentions: hubEndpoint({ method: 'GET', path: '/api/v1/inbox/mentions', response: z.array(inboxMentionSchema) }),
    // The messages of the team behind the app waiting for the caller. A build that never asks for them never has to draw one.
    listSystemMessages: hubEndpoint({ method: 'GET', path: '/api/v1/inbox/system-messages', response: z.array(systemMessageSchema) }),
    markInboxRead: hubEndpoint({ method: 'POST', path: '/api/v1/inbox/read', body: markHandledSchema, response: 'none' }),

    listComputers: hubEndpoint({ method: 'GET', path: '/api/v1/computers', response: computersListSchema }),
    allowOnComputer: hubEndpoint({ method: 'POST', path: '/api/v1/computers/{id}/rules', body: remoteComputerRuleSchema, response: 'none' }),
    getComputerApprovals: hubEndpoint({ method: 'GET', path: '/api/v1/computers/{id}', response: computerApprovalsSchema }),
    updateComputerApprovals: hubEndpoint({ method: 'PATCH', path: '/api/v1/computers/{id}', body: computerApprovalsPatchSchema, response: computerApprovalsSchema }),

    listAiConnections: hubEndpoint({ method: 'GET', path: '/api/v1/ai-connections', response: aiConnectionsViewSchema }),
    createAiConnection: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections', body: createAiConnectionInputSchema, response: aiConnectionCreatedSchema, errors: NO_PLAN }),
    updateAiConnection: hubEndpoint({ method: 'PATCH', path: '/api/v1/ai-connections/{id}', body: updateConnectionSchema, response: 'none', errors: NO_PLAN }),
    deleteAiConnection: hubEndpoint({ method: 'DELETE', path: '/api/v1/ai-connections/{id}', response: 'none', status: 200, errors: NO_PLAN }),
    replaceAiConnectionKey: hubEndpoint({ method: 'PUT', path: '/api/v1/ai-connections/{id}/keys', body: replaceAiConnectionKeyInputSchema, response: 'none', errors: NO_PLAN }),
    getAiConnectionUsage: hubEndpoint({ method: 'GET', path: '/api/v1/ai-connections/{id}/usage', response: connectionUsageSchema, errors: NO_PLAN }),
    setWorkspaceDefaultModel: hubEndpoint({ method: 'PUT', path: '/api/v1/ai-connections/default', body: workspaceDefaultInputSchema, response: 'none', errors: NO_PLAN }),
    setModelPin: hubEndpoint({ method: 'PUT', path: '/api/v1/ai-connections/pins', body: modelPinInputSchema, response: modelPinsSchema }),
    startClaudeSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/claude/start', response: claudeSignInStartSchema, errors: NO_PLAN }),
    finishClaudeSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/claude/finish', body: claudeSignInFinishInputSchema, response: aiConnectionCreatedSchema, errors: NO_PLAN }),
    startCodexSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/codex/start', response: codexSignInStartSchema }),
    pollCodexSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/codex/poll', body: codexSignInPollInputSchema, response: codexSignInPollSchema, errors: { 400: hubErrorSchema, ...NO_PLAN } }),
    startGrokSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/grok/start', response: grokSignInStartSchema, errors: { 400: hubErrorSchema, ...NO_PLAN } }),
    pollGrokSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/grok/poll', body: grokSignInPollInputSchema, response: grokSignInPollSchema, errors: { 400: hubErrorSchema, ...NO_PLAN } }),
    startAntigravitySignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/antigravity/start', response: antigravitySignInStartSchema, errors: { 400: hubErrorSchema, ...NO_PLAN } }),
    finishAntigravitySignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/antigravity/finish', body: antigravitySignInFinishInputSchema, response: aiConnectionCreatedSchema, errors: { 400: hubErrorSchema, 404: hubErrorSchema, ...NO_PLAN } }),
    startKimiSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/kimi/start', response: kimiSignInStartSchema, errors: { 400: hubErrorSchema, ...NO_PLAN } }),
    pollKimiSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/kimi/poll', body: kimiSignInPollInputSchema, response: kimiSignInPollSchema, errors: { 400: hubErrorSchema, 404: hubErrorSchema, ...NO_PLAN } }),
    startMicrosoftSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/microsoft/start', body: microsoftSignInStartInputSchema, response: microsoftSignInStartSchema, errors: { 400: hubErrorSchema, ...NO_PLAN } }),
    pollMicrosoftSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/ai-connections/microsoft/poll', body: microsoftSignInPollInputSchema, response: microsoftSignInStatusSchema, errors: { 400: hubErrorSchema, 404: hubErrorSchema, ...NO_PLAN } }),

    // The pop-in that offers to connect an AI plan (`planNudgeDue`): when it was shown on the workspace,
    // and one more show, kept before it opens and refused while the last one is too recent.
    getPlanNudge: hubEndpoint({ method: 'GET', path: '/api/v1/plan-nudge', response: planNudgeStateSchema }),
    recordPlanNudgeShown: hubEndpoint({ method: 'POST', path: '/api/v1/plan-nudge', response: planNudgeRecordSchema }),
    // Refer a friend: the caller's link and the friends it brought. 404 where the workspace cannot refer.
    getReferral: hubEndpoint({ method: 'GET', path: '/api/v1/referral', response: referralViewSchema, errors: { 404: hubErrorSchema } }),

    // The What's new sheet: the announcements written for the phone, and the cursor of what was read there.
    getWhatsNew: hubEndpoint({ method: 'GET', path: '/api/v1/changelog', query: whatsNewQuerySchema, response: whatsNewFeedSchema }),
    markWhatsNewSeen: hubEndpoint({ method: 'POST', path: '/api/v1/changelog/seen', body: markWhatsNewSeenSchema, response: 'none' }),

    // Buying in the app (Apple In-App Purchase, Google Play Billing): what the workspace may buy and
    // holds, a transaction handed over for the hub to verify and apply, and in the United States the
    // signed link to the web's checkout.
    getStoreBilling: hubEndpoint({ method: 'GET', path: '/api/v1/billing/store', response: storeBillingSchema }),
    postStorePurchase: hubEndpoint({ method: 'POST', path: '/api/v1/billing/store/purchases', body: storePurchaseRequestSchema, response: storePurchaseResultSchema, errors: { 403: hubErrorSchema, 422: hubErrorSchema } }),
    getStoreWebCheckout: hubEndpoint({ method: 'GET', path: '/api/v1/billing/store/web-checkout', query: storeWebCheckoutQuerySchema, response: storeWebCheckoutSchema, errors: { 404: hubErrorSchema } }),

    getOnboarding: hubEndpoint({ method: 'GET', path: '/api/v1/onboarding', response: onboardingStateSchema }),
    saveOnboardingIntake: hubEndpoint({ method: 'POST', path: '/api/v1/onboarding/intake', body: foremanIntakeSchema, response: 'none', status: 200 }),
    saveOnboardingApps: hubEndpoint({ method: 'POST', path: '/api/v1/onboarding/apps', body: onboardingAppsInputSchema, response: 'none' }),
    decideOnboardingIndustry: hubEndpoint({ method: 'POST', path: '/api/v1/onboarding/industry', body: foremanIndustryRequestSchema, response: foremanIndustryResultSchema }),
    startOnboardingTrial: hubEndpoint({ method: 'POST', path: '/api/v1/onboarding/trial', response: foremanTrialResultSchema, errors: { 409: hubErrorSchema } }),
    claimOnboardingEngine: hubEndpoint({ method: 'POST', path: '/api/v1/onboarding/engine', response: 'none' }),
    getOnboardingEngine: hubEndpoint({ method: 'GET', path: '/api/v1/onboarding/engine', response: onboardingEngineSchema }),
    finishOnboarding: hubEndpoint({ method: 'POST', path: '/api/v1/onboarding/finish', response: 'none' }),

    getForemanEngineFiles: hubEndpoint({ method: 'GET', path: '/api/v1/foreman/files', response: foremanEngineFilesSchema }),
    listForemanConversations: hubEndpoint({ method: 'GET', path: '/api/v1/foreman/conversations', query: conversationListQuerySchema, response: z.array(conversationSchema) }),
    // The points of a check-in that spoke, under its title on the card pinned on top of « Needs you ».
    getCheckinPoints: hubEndpoint({ method: 'GET', path: '/api/v1/foreman/conversations/{id}/points', response: checkinPointsResponseSchema }),
    // A key typed in a form of the Chief of Staff, sent where its request says: the Vault when it asked for it.
    answerForemanSecretRequest: hubEndpoint({ method: 'POST', path: '/api/v1/foreman/conversations/{id}/secret', body: foremanSecretAnswerSchema, response: foremanSecretAnsweredSchema, errors: { 403: hubErrorSchema } }),
    getForemanState: hubEndpoint({ method: 'GET', path: '/api/chat/foreman/state', response: foremanStateSchema }),
    getForemanConversation: hubEndpoint({ method: 'GET', path: '/api/chat/foreman/engine', query: foremanConversationQuerySchema, response: foremanConversationReplySchema }),
    sendForemanMessage: hubEndpoint({ method: 'POST', path: '/api/chat/foreman/engine', body: hubForemanChatRequestSchema, response: 'ui-message-stream', headers: CHAT_HEADERS, errors: { 409: hubErrorSchema } }),
    stopForeman: hubEndpoint({ method: 'DELETE', path: '/api/chat/foreman/engine', query: foremanStopQuerySchema, response: 'none', status: 200 }),

    sendChatMessage: hubEndpoint({ method: 'POST', path: '/api/chat', body: hubChatRequestSchema, response: 'ui-message-stream', headers: CHAT_HEADERS, errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    resumeChat: hubEndpoint({ method: 'GET', path: '/api/chat/resume', query: chatResumeQuerySchema, response: 'ui-message-stream', emptyStatus: 204 }),
    askSideQuestion: hubEndpoint({ method: 'POST', path: '/api/chat/side-question', body: hubSideQuestionRequestSchema, response: sideQuestionReplySchema, errors: SIDE_QUESTION_REFUSALS }),
    askForemanSideQuestion: hubEndpoint({ method: 'POST', path: '/api/chat/foreman/side-question', body: hubForemanSideQuestionRequestSchema, response: sideQuestionReplySchema, errors: { ...SIDE_QUESTION_REFUSALS, 403: sideQuestionErrorSchema } }),

    uploadAgentFile: hubEndpoint({ method: 'POST', path: '/api/files/stream', query: agentFileUploadQuerySchema, body: 'bytes', response: fileUploadedSchema, status: 201 }),
    uploadForemanFile: hubEndpoint({ method: 'POST', path: '/api/foreman/files/stream', query: foremanFileUploadQuerySchema, body: 'bytes', response: fileUploadedSchema, status: 201 }),
    readAgentFile: hubEndpoint({ method: 'GET', path: '/api/files/raw', query: agentFileQuerySchema, response: 'bytes' }),
    readForemanFile: hubEndpoint({ method: 'GET', path: '/api/foreman/files/raw', query: foremanFileQuerySchema, response: 'bytes' }),
    transcribeVoice: hubEndpoint({ method: 'POST', path: '/api/voice/transcribe', query: transcribeQuerySchema, body: 'bytes', response: transcriptionSchema }),
    startCall: hubEndpoint({ method: 'POST', path: '/api/voice/call', body: callRequestSchema, response: startedCallSchema }),
    endCall: hubEndpoint({ method: 'POST', path: '/api/voice/call/end', body: callRequestSchema, response: endedCallSchema }),
    speakSentence: hubEndpoint({ method: 'GET', path: '/api/voice/speak', query: speakQuerySchema, response: 'bytes', errors: { 501: hubErrorSchema } }),
} satisfies Record<string, HubEndpoint>

export type MobileApi = typeof mobileApi

// The pages of the hub the app shows rather than calls: the board behind the sign-in, a coworker's
// screen, the web app a person can open from a chat, the Rewind, the diagrams and the formulas.
export const mobilePages = {
    authBoard: { method: 'GET', path: '/render/app-auth', query: z.object({ theme: z.enum(['light', 'dark']) }) },
    // The viewer reads its socket and its mode from the fragment, which no request carries.
    desktopViewer: { method: 'GET', path: '/desktop-view' },
    webApp: { method: 'GET', path: '/', query: z.object({ agent: z.string().optional() }) },
    // The Rewind story, drawn from the year the app hands it, with no session of its own.
    rewindStory: { method: 'GET', path: '/rewind-embed' },
    // A diagram of a Brain page or a chat, drawn from the Mermaid source the app hands it.
    diagramEmbed: { method: 'GET', path: '/diagram-embed' },
    // A `$$` formula of a chat, drawn by KaTeX from the source the app hands it.
    mathEmbed: { method: 'GET', path: '/math-embed' },
} satisfies Record<string, HubPage>
