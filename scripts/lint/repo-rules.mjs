// The rules of CLAUDE.md that a linter can hold, shared by the root `eslint.config.mjs` (the engine, the
// packages, the desktop app) and `apps/ui/eslint.config.mjs`. Each rule is a ratchet: the files that broke it
// when it came in sit in FROZEN and are left alone, every other file is refused.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RegExpParser } from '@eslint-community/regexpp'
import { builtinRules } from 'eslint/use-at-your-own-risk'
import regexpPlugin from 'eslint-plugin-regexp'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

// Past this, a file warns in apps/ui and `pnpm hygiene:diff` refuses to let a change grow it, in any app.
export const MAX_LINES_WARN = 600

const TEST_FILES = ['**/*.test.{ts,tsx,mts,mjs}']
// Only extensions both configs already lint: a bare `**` would make ESLint try every other file of the folder.
const SOURCE_FILES = '**/*.{js,mjs,cjs,ts,tsx,mts}'

// The files that broke each rule on 07/12/2026, found by parsing the tree. Frozen: a list can only shrink.
// A file leaves its list once it is fixed, and no file is ever added. `RERUN_LINT_UNFREEZE=1 pnpm exec eslint .`
// (and the same in apps/ui) reports these files too, to find the entries that no longer fire.
export const FROZEN = {
    'rerun/no-floating-catch': [
        'apps/desktop-app/src/main/remote-computer/screen/controller.ts',
        'apps/desktop-app/src/main/remote-computer/screen/index.ts',
        'apps/ui/app/api/chat/foreman/engine/route.ts',
        'apps/ui/app/api/chat/route.ts',
        'apps/ui/cloud-oss/tasks.ts',
        'apps/ui/components/brand/WorkspaceBrandProvider.tsx',
        'apps/ui/components/chat/ChatComposer.tsx',
        'apps/ui/components/chat/QuestionForm.tsx',
        'apps/ui/components/chat/feature-request/FeatureRequestReceipt.tsx',
        'apps/ui/components/desktop-shell/coworker-dock/useDockChat.ts',
        'apps/ui/components/desktop/DesktopViewer.tsx',
        'apps/ui/components/pwa/RegisterSW.tsx',
        'apps/ui/components/workspace/WorkspaceFeaturesProvider.tsx',
        'apps/ui/ee/components/templates/SaveAsTemplate.tsx',
        'apps/ui/ee/lib/billing/plan-payment.ts',
        'apps/ui/hooks/useBrainProposalCount.ts',
        'apps/ui/hooks/useGettingStarted.ts',
        'apps/ui/hooks/useMessageFeedback.ts',
        'apps/ui/hooks/usePresenceHeartbeat.ts',
        'apps/ui/hooks/useTabSignals.ts',
        'apps/ui/hooks/useVisibleInterval.ts',
        'apps/ui/hooks/useVoiceRecorder.ts',
        'apps/ui/lib/foreman/member-turn.ts',
        'apps/ui/lib/notifications/browser.ts',
        'apps/ui/stores/brain.store.ts',
        'apps/ui/stores/changelog.store.ts',
        'packages/ui/src/experts/HoloExpertCard.tsx',
        'packages/ui/src/primitives/live-waveform.tsx',
    ],
    'rerun/no-raw-supabase-read': [
        'apps/ui/scripts/verify-templates.mts',
    ],
    'rerun/no-cross-app-import': [
        'apps/desktop-app/e2e/chat-stream.mjs',
    ],
    'rerun/no-cloud-import': [],
    'rerun/no-next-in-kit': [],
    'rerun/no-lucide-import': [],
    // Frozen on 30/12/2026.
    'rerun/no-queued-read': [
        'apps/ui/components/academy/AcademyDialog.tsx',
        'apps/ui/components/account/SecurityTab.tsx',
        'apps/ui/components/agent/AgentPanelLogs.tsx',
        'apps/ui/components/agent/AgentPanelMonitoring.tsx',
        'apps/ui/components/agent/AgentPanelScheduled.tsx',
        'apps/ui/components/agent/AgentPanelServices.tsx',
        'apps/ui/components/agent/AgentPanelTools.tsx',
        'apps/ui/components/agent/AgentPanelTriggers.tsx',
        'apps/ui/components/agent/ScriptRoutine.tsx',
        'apps/ui/components/agent/TriggerEditor.tsx',
        'apps/ui/components/agent/share/useCoworkerShareCards.ts',
        'apps/ui/components/agent/sheet/AgentChatsList.tsx',
        'apps/ui/components/agent/sheet/BuddyCustomizer.tsx',
        'apps/ui/components/agent/sheet/useThreadFolders.ts',
        'apps/ui/components/agent/sheet/useThreadPages.ts',
        'apps/ui/components/agent/skills/AgentPanelSkills.tsx',
        'apps/ui/components/agent/skills/SkillEditor.tsx',
        'apps/ui/components/agent/skills/SkillFileEditor.tsx',
        'apps/ui/components/audit/AuditLogPanel.tsx',
        'apps/ui/components/brain/BrainFiles.tsx',
        'apps/ui/components/brain/BrainPageHistory.tsx',
        'apps/ui/components/brain/BrainSkillHistory.tsx',
        'apps/ui/components/brain/BrainSkills.tsx',
        'apps/ui/components/brain/useBrainWorkspace.ts',
        'apps/ui/components/brand/WorkspaceBrandProvider.tsx',
        'apps/ui/components/builder/BuilderView.tsx',
        'apps/ui/components/chat/AttachmentLightbox.tsx',
        'apps/ui/components/chat/HitlReceipt.tsx',
        'apps/ui/components/chat/RoutineOfferDock.tsx',
        'apps/ui/components/chat/SecretRequestBlock.tsx',
        'apps/ui/components/chat/SetupEventCards.tsx',
        'apps/ui/components/chat/agent-chat/useCoworkerConversation.ts',
        'apps/ui/components/chat/routine-runs/useRoutineRuns.ts',
        'apps/ui/components/chat/trigger-origin/RunOriginLink.tsx',
        'apps/ui/components/computers/useComputers.ts',
        'apps/ui/components/connections/DeleteConnectionButton.tsx',
        'apps/ui/components/control-center/useConversationSearch.ts',
        'apps/ui/components/coworker-domain/CoworkerDomainSettings.tsx',
        'apps/ui/components/desktop-shell/coworker-dock/useDockChat.ts',
        'apps/ui/components/dialogs/AgentShareDeepLinkDialog.tsx',
        'apps/ui/components/dialogs/ApiKeysPage.tsx',
        'apps/ui/components/dialogs/BoxAccessDialog.tsx',
        'apps/ui/components/dialogs/LinkedinProDialog.tsx',
        'apps/ui/components/dialogs/ServersDialog.tsx',
        'apps/ui/components/dialogs/SlackProDialog.tsx',
        'apps/ui/components/dialogs/TelegramDialog.tsx',
        'apps/ui/components/dialogs/TemplateDeepLinkDialog.tsx',
        'apps/ui/components/dialogs/WhatsappProDialog.tsx',
        'apps/ui/components/dialogs/webhooks/WebhooksPage.tsx',
        'apps/ui/components/foreman/useForemanChat.ts',
        'apps/ui/components/foreman/useForemanFiles.ts',
        'apps/ui/components/machine/useRestoreStage.ts',
        'apps/ui/components/published/PublishPolicyField.tsx',
        'apps/ui/components/published/PublishedChatCard.tsx',
        'apps/ui/components/published/ShareDialog.tsx',
        'apps/ui/components/published/ShareLiveData.tsx',
        'apps/ui/components/published/WorkspacePublishedList.tsx',
        'apps/ui/components/published/domain/usePageDomains.ts',
        'apps/ui/components/services/AppAccountPicker.tsx',
        'apps/ui/components/services/ServiceSuggestionBlock.tsx',
        'apps/ui/components/settings/AccountSettingsPages.tsx',
        'apps/ui/components/settings/WorkspaceMembersPage.tsx',
        'apps/ui/components/settings/WorkspacePrivacyPage.tsx',
        'apps/ui/components/settings/roles/WorkspaceRolesPage.tsx',
        'apps/ui/components/settings/useWorkspaceDeletion.tsx',
        'apps/ui/components/storage/StoragePageHost.tsx',
        'apps/ui/components/usage/UsagePage.tsx',
        'apps/ui/components/workspace/WorkspaceFeaturesProvider.tsx',
        'apps/ui/hooks/useAgentThreads.ts',
        'apps/ui/hooks/useAgentVariables.ts',
        'apps/ui/hooks/useApprovalApprover.ts',
        'apps/ui/hooks/useAwaitedThumbnail.ts',
        'apps/ui/hooks/useBrainAutosave.ts',
        'apps/ui/hooks/useCatalogServices.ts',
        'apps/ui/hooks/useChiefOfStaffRecap.ts',
        'apps/ui/hooks/useEngineConversation.ts',
        'apps/ui/hooks/useInboxRowPeeks.ts',
        'apps/ui/hooks/useLibraryTemplates.ts',
        'apps/ui/hooks/useMemberProfiles.ts',
        'apps/ui/hooks/useMentionMembers.ts',
        'apps/ui/hooks/useMessageFeedback.ts',
        'apps/ui/hooks/usePinnedModels.ts',
        'apps/ui/hooks/useRunAlerts.ts',
        'apps/ui/hooks/useSessionReplay.ts',
        'apps/ui/hooks/useSkillProposals.ts',
    ],
    // Frozen on 26/12/2026.
    'rerun/no-leading-quantifier-regex': [
        'apps/engine/bench/tokens/calibration.ts',
        'apps/ui/lib/brand/help-center.ts',
    ],
    'rerun/no-super-linear-regex': [
        'apps/desktop-app/src/main/identity.ts',
        'apps/engine/src/datadir/steps/06-vault-adopt.ts',
        'apps/engine/src/desktop/control.ts',
        'apps/ui/lib/brand/help-center.ts',
        'apps/ui/lib/foreman/search-docs.ts',
        'packages/contracts/src/message-preview.ts',
    ],
}

// Where a rule does not apply, for good: the self-hosted icon sets are what `@/lib/icons` serves.
const EXEMPT = {
    'rerun/no-lucide-import': ['apps/ui/cloud-oss/icons.ts', 'apps/ui/cloud-oss/sticker-icons.ts', 'apps/ui/cloud-oss/ui-icons.ts'],
}

const LINTED_DIRS = ['apps/engine', 'apps/desktop-app', 'apps/ui', 'packages']

const toPosix = file => file.split(path.sep).join('/')
const appOf = file => /^apps\/([^/]+)(\/|$)/.exec(file)?.[1]

function importTargetRule(message, refuses) {
    return {
        meta: { type: 'problem', schema: [], messages: { refused: message } },
        create(context) {
            const importer = toPosix(path.relative(REPO_ROOT, context.filename))
            const check = (node, source) => {
                if (typeof source !== 'string' || !source.startsWith('.')) return
                const target = toPosix(path.relative(REPO_ROOT, path.resolve(path.dirname(context.filename), source)))
                if (refuses(importer, target)) context.report({ node, messageId: 'refused' })
            }
            const checkSource = node => check(node, node.source?.value)
            return {
                ImportDeclaration: checkSource,
                ExportNamedDeclaration: checkSource,
                ExportAllDeclaration: checkSource,
                ImportExpression: checkSource,
                'CallExpression[callee.type="Identifier"][callee.name="require"]': node => check(node, node.arguments[0]?.value),
            }
        },
    }
}

// Whether a part of a pattern can refuse a position: what follows a leading quantifier then sends the
// search back over the whole run, at every position of the text.
function canFail(element) {
    switch (element.type) {
        case 'Quantifier':
            return element.min > 0 && canFail(element.element)
        case 'Group':
        case 'CapturingGroup':
            return element.alternatives.every(alternative => alternative.elements.some(canFail))
        default:
            return true
    }
}

const LINE_FEED = 10

// Whether a run of this element can hold a line break, and with it the line starts `^` matches under `m`.
function crossesLines(element, flags) {
    switch (element.type) {
        case 'CharacterSet':
            return element.kind === 'space' ? !element.negate : element.kind === 'any' ? flags.includes('s') : element.negate
        case 'Character':
            return element.value === LINE_FEED
        case 'CharacterClassRange':
            return element.min.value <= LINE_FEED && LINE_FEED <= element.max.value
        case 'CharacterClass':
            return element.negate !== element.elements.some(part => crossesLines(part, flags))
        default:
            return false
    }
}

// An optional element (`-?`) refuses no position, nor does `^` or `$` under `m` before a run that crosses lines:
// the run behind them still opens the pattern. `\b` and lookarounds do pick the positions, and are let through.
function opensOnUnboundedQuantifier(elements, flags, afterLineAnchor = false) {
    const [first, ...rest] = elements
    if (!first) return false
    switch (first.type) {
        case 'Group':
        case 'CapturingGroup':
            return first.alternatives.some(alternative => opensOnUnboundedQuantifier([...alternative.elements, ...rest], flags, afterLineAnchor))
        case 'Assertion':
            return (first.kind === 'start' || first.kind === 'end') && flags.includes('m') && opensOnUnboundedQuantifier(rest, flags, true)
        case 'Quantifier':
            if (first.max !== Infinity) return first.min === 0 && opensOnUnboundedQuantifier(rest, flags, afterLineAnchor)
            return (!afterLineAnchor || crossesLines(first.element, flags)) && rest.some(canFail)
        default:
            return false
    }
}

const regexParser = new RegExpParser()

function hasLeadingQuantifier({ pattern, flags }) {
    if (flags.includes('y')) return false
    try {
        const parsed = regexParser.parsePattern(pattern, 0, pattern.length, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') })
        return parsed.alternatives.some(alternative => opensOnUnboundedQuantifier(alternative.elements, flags))
    } catch {
        // A pattern regexpp cannot read (a syntax newer than it) is let through rather than failing the lint of the whole file.
        return false
    }
}

const leadingQuantifierRule = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            refused:
                'This pattern opens on an unbounded quantifier and is tried again from every position, which gets slow on a long text. Anchor it (^), read the text with indexOf / lastIndexOf / endsWith, or start it on a literal.',
        },
    },
    create(context) {
        return {
            'Literal[regex]': node => {
                if (hasLeadingQuantifier(node.regex)) context.report({ node, messageId: 'refused' })
            },
        }
    },
}

const restrictedSyntax = builtinRules.get('no-restricted-syntax')
const restrictedImports = builtinRules.get('no-restricted-imports')

const rerunPlugin = {
    meta: { name: 'rerun' },
    rules: {
        'no-floating-catch': restrictedSyntax,
        'no-raw-supabase-read': restrictedSyntax,
        'no-next-in-kit': restrictedImports,
        'no-lucide-import': restrictedImports,
        'no-queued-read': restrictedSyntax,
        // Two quantifiers that can trade the same characters backtrack polynomially: read the text with indexOf and
        // slice, or with quantifiers that cannot overlap. Not caught: a regex that rescans to the end from each start
        // (`<[^>]+>` on a run of `<`).
        'no-super-linear-regex': regexpPlugin.rules['no-super-linear-backtracking'],
        'no-cross-app-import': importTargetRule(
            "An app never imports another app's source: move what both need to a package (@rerun/contracts, @rerun/ui…).",
            (importer, target) => Boolean(appOf(target)) && appOf(target) !== appOf(importer),
        ),
        'no-leading-quantifier-regex': leadingQuantifierRule,
        'no-cloud-import': importTargetRule(
            'Public code never imports the private cloud/ folder: reach it through @rerun/cloud/<domain>, with its twin in apps/ui/cloud-oss/.',
            (_importer, target) => /^cloud(\/|$)/.test(target),
        ),
    },
}

const FLOATING_CATCH_MESSAGE =
    "A promise left to run with its failure swallowed: use bestEffort(work, label) from @rerun/contracts, which reports the failure, or await it and handle the error."
const SWALLOWING_HANDLERS = [
    '[arguments.0.body.type="BlockStatement"][arguments.0.body.body.length=0]',
    '[arguments.0.body.type="Identifier"][arguments.0.body.name="undefined"]',
    '[arguments.0.body.type="Literal"][arguments.0.body.raw="null"]',
]
const STATEMENT_POSITIONS = ['ExpressionStatement', 'UnaryExpression[operator="void"]']
const floatingCatchSelectors = STATEMENT_POSITIONS.flatMap(position =>
    [`${position} >`, `${position} > ChainExpression >`].flatMap(parent =>
        SWALLOWING_HANDLERS.map(handler => `${parent} CallExpression[callee.property.name="catch"][arguments.0.type="ArrowFunctionExpression"]${handler}`),
    ),
)

const QUEUED_READ_MESSAGE =
    'Next runs the server actions of a page one after the other, with no time limit: a read made through one waits behind every other. Read it with readBootPart / readBootPartFor (a part of /api/bootstrap) or readFromHub (/api/reads), inside useActionRead, and show ReadError when it fails.'
const READ_ACTION = '[name=/^(list|get|read|load|fetch|search|recall)[A-Z][A-Za-z0-9]*Action$/]'

const RULES = {
    'rerun/no-floating-catch': {
        dirs: LINTED_DIRS,
        options: floatingCatchSelectors.map(selector => ({ selector, message: FLOATING_CATCH_MESSAGE })),
    },
    'rerun/no-raw-supabase-read': {
        dirs: ['apps/ui', 'packages'],
        options: [
            {
                selector: 'CallExpression[callee.property.name="select"][callee.object.type="CallExpression"][callee.object.callee.property.name="from"]',
                message: 'A Supabase read goes through the typed helpers (selectSingle, selectMaybeSingle, selectMany, selectAll, selectCount…), never a raw .from().select(). Writes stay raw, with their payload type.',
            },
        ],
    },
    'rerun/no-queued-read': {
        dirs: ['apps/ui/components', 'apps/ui/hooks', 'apps/ui/stores'],
        options: [`CallExpression > Identifier.callee${READ_ACTION}`, `CallExpression[callee.name="useActionRead"] > Identifier.arguments${READ_ACTION}`].map(selector => ({ selector, message: QUEUED_READ_MESSAGE })),
    },
    'rerun/no-super-linear-regex': { dirs: LINTED_DIRS, options: [] },
    'rerun/no-cross-app-import': { dirs: LINTED_DIRS, options: [], tests: true },
    'rerun/no-cloud-import': { dirs: LINTED_DIRS, options: [], tests: true },
    'rerun/no-leading-quantifier-regex': { dirs: LINTED_DIRS, options: [] },
    'rerun/no-next-in-kit': {
        dirs: ['packages/ui'],
        tests: true,
        options: [
            {
                paths: [
                    { name: 'next', message: '@rerun/ui runs in every app, the desktop one included: it never imports Next.' },
                    { name: 'next-intl', message: '@rerun/ui never imports next-intl: its text goes through useKitTranslations.' },
                ],
                patterns: [{ group: ['next/*', 'next-intl/*'], message: '@rerun/ui runs in every app, the desktop one included: it never imports Next nor next-intl.' }],
            },
        ],
    },
    'rerun/no-lucide-import': {
        dirs: ['apps/ui'],
        tests: true,
        options: [
            {
                paths: [{ name: 'lucide-react', message: "Icons come from '@/lib/icons', never from lucide-react directly." }],
                patterns: [{ group: ['lucide-react/*'], message: "Icons come from '@/lib/icons', never from lucide-react directly." }],
            },
        ],
    },
}

// A route path is a glob to ESLint: `[id]` would match the letter i or d, `(ee)` could start an extglob.
const exactPath = file => file.replace(/[[\](){}*?!+@]/g, '\\$&')

// `base` is the folder of the calling eslint.config, relative to the repository: its globs are relative to it.
function globsUnder(base, dirs) {
    if (base === '.') return dirs.map(dir => `${dir}/${SOURCE_FILES}`)
    return dirs.flatMap(dir => {
        if (dir === base || base.startsWith(`${dir}/`)) return [SOURCE_FILES]
        if (dir.startsWith(`${base}/`)) return [`${dir.slice(base.length + 1)}/${SOURCE_FILES}`]
        return []
    })
}

function filesUnder(base, files) {
    const inBase = base === '.' ? files : files.filter(file => file.startsWith(`${base}/`)).map(file => file.slice(base.length + 1))
    return inBase.map(exactPath)
}

export function repoRuleConfigs(base = '.') {
    const unfrozen = process.env.RERUN_LINT_UNFREEZE === '1'
    return Object.entries(RULES).flatMap(([rule, { dirs, options, tests }]) => {
        const files = globsUnder(base, dirs)
        if (files.length === 0) return []
        const frozen = unfrozen ? [] : FROZEN[rule]
        return [
            {
                name: rule,
                files,
                ignores: [...(tests ? [] : TEST_FILES), ...filesUnder(base, [...frozen, ...(EXEMPT[rule] ?? [])])],
                plugins: { rerun: rerunPlugin },
                rules: { [rule]: ['error', ...options] },
            },
        ]
    })
}
