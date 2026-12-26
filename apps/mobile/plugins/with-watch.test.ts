import { IOSConfig } from 'expo/config-plugins'

type Config = { ios?: Record<string, unknown>; extra?: Record<string, unknown>; [key: string]: unknown }
type Plugin = ((config: Config) => Config) & {
    addWatchApp: (project: Project, options: Record<string, unknown>) => Project
    addWatchWidgets: (project: Project, options: Record<string, unknown>) => Project
}
type Project = ReturnType<typeof IOSConfig.XcodeUtils.getPbxproj>

// The app's TypeScript program has no Node types.
type NodeFs = { mkdirSync(path: string, options: { recursive: boolean }): void; mkdtempSync(prefix: string): string; rmSync(path: string, options: { recursive: boolean; force: boolean }): void; writeFileSync(path: string, data: string): void }
/* eslint-disable @typescript-eslint/no-require-imports */
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs') as NodeFs
const { tmpdir } = require('node:os') as { tmpdir(): string }
const { join } = require('node:path') as { join(...parts: string[]): string }
const withWatch = require('./with-watch') as Plugin
/* eslint-enable @typescript-eslint/no-require-imports */

const OPTIONS = { bundleIdentifier: 'build.rerun.app.watchkitapp', sources: ['WatchApp.swift', 'WatchHome.swift', 'WatchModels.swift', 'WatchShared.swift'], marketingVersion: '1.0.6', buildNumber: '9' }
const GROUP = { 'com.apple.security.application-groups': ['group.build.rerun.app.watch'] }
const WIDGET_OPTIONS = { bundleIdentifier: 'build.rerun.app.watchkitapp.widgets', sources: ['RerunWatchWidgets.swift'], shared: ['WatchModels.swift', 'WatchShared.swift'], marketingVersion: '1.0.6', buildNumber: '9' }

const APP_PROJECT = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {};
	objectVersion = 46;
	objects = {
/* Begin PBXBuildFile section */
/* End PBXBuildFile section */
/* Begin PBXFileReference section */
		A1 /* Rerun.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = Rerun.app; sourceTree = BUILT_PRODUCTS_DIR; };
/* End PBXFileReference section */
/* Begin PBXGroup section */
		A2 = {isa = PBXGroup; children = (A3 /* Products */, ); sourceTree = "<group>"; };
		A3 /* Products */ = {isa = PBXGroup; children = (A1 /* Rerun.app */, ); name = Products; sourceTree = "<group>"; };
/* End PBXGroup section */
/* Begin PBXNativeTarget section */
		A4 /* Rerun */ = {isa = PBXNativeTarget; buildConfigurationList = A5; buildPhases = (); buildRules = (); dependencies = (); name = Rerun; productName = Rerun; productReference = A1; productType = "com.apple.product-type.application"; };
/* End PBXNativeTarget section */
/* Begin PBXProject section */
		A6 /* Project object */ = {isa = PBXProject; attributes = {}; buildConfigurationList = A5; mainGroup = A2; productRefGroup = A3; targets = (A4 /* Rerun */, ); };
/* End PBXProject section */
/* Begin XCBuildConfiguration section */
		A7 /* Release */ = {isa = XCBuildConfiguration; buildSettings = {PRODUCT_NAME = Rerun; }; name = Release; };
/* End XCBuildConfiguration section */
/* Begin XCConfigurationList section */
		A5 = {isa = XCConfigurationList; buildConfigurations = (A7 /* Release */, ); defaultConfigurationName = Release; };
/* End XCConfigurationList section */
	};
	rootObject = A6 /* Project object */;
}
`

describe('with-watch', () => {
    let root: string
    let project: Project

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'watch-'))
        mkdirSync(join(root, 'ios', 'Rerun.xcodeproj'), { recursive: true })
        writeFileSync(join(root, 'ios', 'Rerun.xcodeproj', 'project.pbxproj'), APP_PROJECT)
        project = IOSConfig.XcodeUtils.getPbxproj(root)
    })
    afterEach(() => rmSync(root, { recursive: true, force: true }))

    const objects = () => project.hash.project.objects
    const entries = (section: string): [string, Record<string, any>][] => Object.entries(objects()[section] ?? {}).filter(([key]) => !key.endsWith('_comment')) as [string, Record<string, any>][]
    const targetNamed = (name: string) => entries('PBXNativeTarget').find(([, target]) => target.name === name)
    const phasesOf = (target: Record<string, any>, section: string) => target.buildPhases.map((phase: { value: string }) => objects()[section]?.[phase.value]).filter(Boolean)
    const names = (phase: { files: { comment: string }[] }) => phase.files.map(file => file.comment)

    it('adds a watchOS app the iPhone app depends on and carries under Watch/', () => {
        withWatch.addWatchApp(project, OPTIONS)

        const [uuid, watch] = targetNamed('RerunWatch')!
        expect(watch.productType).toBe('"com.apple.product-type.application"')
        const [, app] = targetNamed('Rerun')!
        const dependencies = app.dependencies.map((dependency: { value: string }) => objects().PBXTargetDependency[dependency.value].target)
        expect(dependencies).toEqual([uuid])
        const [embed] = phasesOf(app, 'PBXCopyFilesBuildPhase')
        expect(embed).toMatchObject({ name: '"Embed Watch Content"', dstPath: '"$(CONTENTS_FOLDER_PATH)/Watch"', dstSubfolderSpec: 16 })
        expect(names(embed)).toEqual(['RerunWatch.app in Embed Watch Content'])
    })

    it('compiles its Swift files and its icon for watchOS, with the version of the app', () => {
        withWatch.addWatchApp(project, OPTIONS)

        const [, watch] = targetNamed('RerunWatch')!
        expect(names(phasesOf(watch, 'PBXSourcesBuildPhase')[0])).toEqual(['WatchApp.swift in Sources', 'WatchHome.swift in Sources', 'WatchModels.swift in Sources', 'WatchShared.swift in Sources'])
        expect(names(phasesOf(watch, 'PBXResourcesBuildPhase')[0])).toEqual(['Assets.xcassets in Resources'])
        const configurations = entries('XCBuildConfiguration').filter(([, configuration]) => configuration.buildSettings.INFOPLIST_FILE === 'RerunWatch/RerunWatch-Info.plist')
        expect(configurations.map(([, configuration]) => configuration.name)).toEqual(['Debug', 'Release'])
        for (const [, { buildSettings }] of configurations) {
            expect(buildSettings).toMatchObject({ PRODUCT_BUNDLE_IDENTIFIER: '"build.rerun.app.watchkitapp"', SDKROOT: 'watchos', WATCHOS_DEPLOYMENT_TARGET: '"26.0"', TARGETED_DEVICE_FAMILY: '4', MARKETING_VERSION: '"1.0.6"', CURRENT_PROJECT_VERSION: '"9"', CODE_SIGN_ENTITLEMENTS: 'RerunWatch/RerunWatch.entitlements' })
        }
    })

    it('embeds the complication in the watch app, compiling the files they share through build files of its own', () => {
        withWatch.addWatchApp(project, OPTIONS)
        withWatch.addWatchWidgets(project, WIDGET_OPTIONS)

        const [uuid, widgets] = targetNamed('RerunWatchWidgets')!
        expect(widgets.productType).toBe('"com.apple.product-type.app-extension"')
        const [, watch] = targetNamed('RerunWatch')!
        const dependencies = watch.dependencies.map((dependency: { value: string }) => objects().PBXTargetDependency[dependency.value].target)
        expect(dependencies).toEqual([uuid])
        const [embed] = phasesOf(watch, 'PBXCopyFilesBuildPhase')
        expect(embed).toMatchObject({ name: '"Embed Foundation Extensions"', dstSubfolderSpec: 13 })
        expect(names(embed)).toEqual(['RerunWatchWidgets.appex in Embed Foundation Extensions'])

        const watchSources = phasesOf(watch, 'PBXSourcesBuildPhase')[0].files
        const widgetSources = phasesOf(widgets, 'PBXSourcesBuildPhase')[0].files
        expect(names({ files: widgetSources })).toEqual(['RerunWatchWidgets.swift in Sources', 'WatchModels.swift in Sources', 'WatchShared.swift in Sources'])
        const buildFile = (file: { value: string }) => objects().PBXBuildFile[file.value]
        const shared = (files: { value: string; comment: string }[]) => files.filter(file => file.comment === 'WatchShared.swift in Sources')[0]
        expect(shared(widgetSources).value).not.toBe(shared(watchSources).value)
        expect(buildFile(shared(widgetSources)).fileRef).toBe(buildFile(shared(watchSources)).fileRef)

        const configurations = entries('XCBuildConfiguration').filter(([, configuration]) => configuration.buildSettings.INFOPLIST_FILE === 'RerunWatchWidgets/RerunWatchWidgets-Info.plist')
        expect(configurations).toHaveLength(2)
        for (const [, { buildSettings }] of configurations) {
            expect(buildSettings).toMatchObject({ PRODUCT_BUNDLE_IDENTIFIER: '"build.rerun.app.watchkitapp.widgets"', SDKROOT: 'watchos', CODE_SIGN_ENTITLEMENTS: 'RerunWatchWidgets/RerunWatchWidgets.entitlements', APPLICATION_EXTENSION_API_ONLY: 'YES' })
        }
    })

    it('changes nothing run a second time', () => {
        withWatch.addWatchApp(project, OPTIONS)
        withWatch.addWatchWidgets(project, WIDGET_OPTIONS)
        const once = project.writeSync()
        withWatch.addWatchApp(project, OPTIONS)
        withWatch.addWatchWidgets(project, WIDGET_OPTIONS)
        expect(project.writeSync()).toBe(once)
    })

    it('declares the watch app and its complication EAS signs, with their group, beside the targets already there', () => {
        const config = withWatch({
            ios: { bundleIdentifier: 'build.rerun.app' },
            extra: { eas: { projectId: 'p', build: { experimental: { ios: { appExtensions: [{ targetName: 'NotificationService' }] } } } } },
        })
        expect(config.extra).toMatchObject({
            eas: {
                projectId: 'p',
                build: {
                    experimental: {
                        ios: {
                            appExtensions: [
                                { targetName: 'NotificationService' },
                                { targetName: 'RerunWatch', bundleIdentifier: 'build.rerun.app.watchkitapp', entitlements: GROUP },
                                { targetName: 'RerunWatchWidgets', bundleIdentifier: 'build.rerun.app.watchkitapp.widgets', entitlements: GROUP },
                            ],
                        },
                    },
                },
            },
        })
    })
})
