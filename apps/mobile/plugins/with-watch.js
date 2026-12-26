// The Apple Watch app (watch/*.swift): who needs you and who is at work, on the wrist. A companion app,
// installed with the iPhone app and embedded in it, which only talks to the phone (WatchConnectivity).
// Its complication (watch-complication/*.swift) is a WidgetKit extension embedded in the watch app, which
// reads the crew the app keeps in the group they share.
//
// Its target is built step by step, like the notification service's (with-notification-service.js):
// every step finds what is already there, so it runs in any order with expo-widgets and twice on the
// same project.

const fs = require('fs')
const path = require('path')
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins')

const TARGET = 'RerunWatch'
const WIDGETS = 'RerunWatchWidgets'
const SOURCES_DIRECTORY = path.join(__dirname, 'watch')
const WIDGET_SOURCES_DIRECTORY = path.join(__dirname, 'watch-complication')
// What the complication compiles of the watch app's files: the crew on disk, the faces, the deep link.
const WIDGET_SHARED_SOURCES = ['WatchModels.swift', 'WatchShared.swift']
const EMBED_PHASE = 'Embed Watch Content'
const EMBED_WIDGETS_PHASE = 'Embed Foundation Extensions'
const ASSETS = 'Assets.xcassets'
// Their own names: the other targets' `Info.plist` would otherwise share one file reference with them.
const INFO_PLIST = `${TARGET}-Info.plist`
const WIDGETS_INFO_PLIST = `${WIDGETS}-Info.plist`
const ENTITLEMENTS = `${TARGET}.entitlements`
const WIDGETS_ENTITLEMENTS = `${WIDGETS}.entitlements`
const APP_GROUP = 'group.build.rerun.app.watch'
const URL_SCHEME = 'rerun-watch'
const WATCHOS = '26.0'

const swiftFiles = directory =>
    fs
        .readdirSync(directory)
        .filter(name => name.endsWith('.swift'))
        .sort()

const PLIST_HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">`

const BUNDLE_KEYS = `  <key>CFBundleDevelopmentRegion</key>
  <string>$(DEVELOPMENT_LANGUAGE)</string>
  <key>CFBundleDisplayName</key>
  <string>Rerun</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>$(MARKETING_VERSION)</string>
  <key>CFBundleVersion</key>
  <string>$(CURRENT_PROJECT_VERSION)</string>`

const widgetsInfoPlist = () => `${PLIST_HEAD}
<dict>
${BUNDLE_KEYS}
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
`

const entitlements = () => `${PLIST_HEAD}
<dict>
  <key>com.apple.security.application-groups</key>
  <array>
    <string>${APP_GROUP}</string>
  </array>
</dict>
</plist>
`

const infoPlist = ({ companionIdentifier }) => `${PLIST_HEAD}
<dict>
${BUNDLE_KEYS}
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>${URL_SCHEME}</string>
      </array>
    </dict>
  </array>
  <key>WKApplication</key>
  <true/>
  <key>WKCompanionAppBundleIdentifier</key>
  <string>${companionIdentifier}</string>
</dict>
</plist>
`

// watchOS takes one 1024 pt icon and cuts its circle itself.
const APP_ICON_CONTENTS = {
    images: [{ filename: 'icon.png', idiom: 'universal', platform: 'watchos', size: '1024x1024' }],
    info: { author: 'xcode', version: 1 },
}

const quoted = value => `"${value}"`

function watchOSSettings({ marketingVersion, buildNumber, appleTeamId }) {
    return {
        PRODUCT_NAME: quoted('$(TARGET_NAME)'),
        SDKROOT: 'watchos',
        SUPPORTED_PLATFORMS: quoted('watchos watchsimulator'),
        WATCHOS_DEPLOYMENT_TARGET: quoted(WATCHOS),
        TARGETED_DEVICE_FAMILY: '4',
        MARKETING_VERSION: quoted(marketingVersion),
        CURRENT_PROJECT_VERSION: quoted(buildNumber),
        SWIFT_VERSION: '5.0',
        SKIP_INSTALL: 'YES',
        ...(appleTeamId ? { DEVELOPMENT_TEAM: appleTeamId } : {}),
    }
}

function configurationList(project, name, settings) {
    return project.addXCConfigurationList(
        [
            { name: 'Debug', isa: 'XCBuildConfiguration', buildSettings: { ...settings, SWIFT_OPTIMIZATION_LEVEL: quoted('-Onone') } },
            { name: 'Release', isa: 'XCBuildConfiguration', buildSettings: { ...settings, SWIFT_OPTIMIZATION_LEVEL: quoted('-O') } },
        ],
        'Release',
        `Build configuration list for PBXNativeTarget ${quoted(name)}`
    )
}

function nativeTarget(project, { name, product, productType, configurations }) {
    const target = {
        uuid: project.generateUuid(),
        pbxNativeTarget: {
            isa: 'PBXNativeTarget',
            name,
            productName: name,
            productReference: product.fileRef,
            productType: quoted(productType),
            buildConfigurationList: configurations.uuid,
            buildPhases: [],
            buildRules: [],
            dependencies: [],
        },
    }
    project.addToPbxNativeTargetSection(target)
    project.addToPbxProjectSection(target)
    return target
}

function addWatchApp(project, options) {
    if (project.findTargetKey(TARGET)) return project

    const configurations = configurationList(project, TARGET, {
        ...watchOSSettings(options),
        PRODUCT_BUNDLE_IDENTIFIER: quoted(options.bundleIdentifier),
        INFOPLIST_FILE: `${TARGET}/${INFO_PLIST}`,
        CODE_SIGN_ENTITLEMENTS: `${TARGET}/${ENTITLEMENTS}`,
        ASSETCATALOG_COMPILER_APPICON_NAME: 'AppIcon',
        LD_RUNPATH_SEARCH_PATHS: quoted('$(inherited) @executable_path/Frameworks'),
    })
    const product = project.addProductFile(TARGET, {
        basename: `${TARGET}.app`,
        group: EMBED_PHASE,
        explicitFileType: 'wrapper.application',
        settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] },
        includeInIndex: 0,
        path: `${TARGET}.app`,
        sourceTree: 'BUILT_PRODUCTS_DIR',
    })
    const target = nativeTarget(project, { name: TARGET, product, productType: 'com.apple.product-type.application', configurations })

    // Without these two sections, xcode's `addTargetDependency` does nothing and says nothing.
    const objects = project.hash.project.objects
    objects.PBXTargetDependency ??= {}
    objects.PBXContainerItemProxy ??= {}
    const app = project.getFirstTarget()
    project.addTargetDependency(app.uuid, [target.uuid])

    const sources = options.sources
    project.addBuildPhase(sources, 'PBXSourcesBuildPhase', 'Sources', target.uuid, 'watch2_app', '""')
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid, 'watch2_app', '""')
    project.addBuildPhase([ASSETS], 'PBXResourcesBuildPhase', 'Resources', target.uuid, 'watch2_app', '""')
    embed(project, app.uuid, product, { phase: EMBED_PHASE, folder: 'watch2_app', path: quoted('$(CONTENTS_FOLDER_PATH)/Watch') })
    const { uuid } = project.addPbxGroup([...sources, ASSETS, INFO_PLIST, ENTITLEMENTS], TARGET, TARGET)
    project.addToPbxGroup(uuid, project.getFirstProject().firstProject.mainGroup)
    return project
}

// After the watch app, whose shared files it compiles through their own references.
function addWatchWidgets(project, options) {
    if (project.findTargetKey(WIDGETS)) return project
    const watch = project.findTargetKey(TARGET)
    if (!watch) return project

    const configurations = configurationList(project, WIDGETS, {
        ...watchOSSettings(options),
        PRODUCT_BUNDLE_IDENTIFIER: quoted(options.bundleIdentifier),
        INFOPLIST_FILE: `${WIDGETS}/${WIDGETS_INFO_PLIST}`,
        CODE_SIGN_ENTITLEMENTS: `${WIDGETS}/${WIDGETS_ENTITLEMENTS}`,
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        LD_RUNPATH_SEARCH_PATHS: quoted('$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks'),
    })
    const product = project.addProductFile(WIDGETS, {
        basename: `${WIDGETS}.appex`,
        group: EMBED_WIDGETS_PHASE,
        explicitFileType: quoted('wrapper.app-extension'),
        settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] },
        includeInIndex: 0,
        path: `${WIDGETS}.appex`,
        sourceTree: 'BUILT_PRODUCTS_DIR',
    })
    const target = nativeTarget(project, { name: WIDGETS, product, productType: 'com.apple.product-type.app-extension', configurations })
    project.addTargetDependency(watch, [target.uuid])

    const sources = options.sources
    project.addBuildPhase(sources, 'PBXSourcesBuildPhase', 'Sources', target.uuid, 'app_extension', '""')
    compileShared(project, target.uuid, options.shared)
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid, 'app_extension', '""')
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid, 'app_extension', '""')
    embed(project, watch, product, { phase: EMBED_WIDGETS_PHASE, folder: 'app_extension', path: '""' })
    const { uuid } = project.addPbxGroup([...sources, WIDGETS_INFO_PLIST, WIDGETS_ENTITLEMENTS], WIDGETS, WIDGETS)
    project.addToPbxGroup(uuid, project.getFirstProject().firstProject.mainGroup)
    return project
}

// One build file per target and per file, as Xcode makes them: xcode's `addBuildPhase` would hand the
// complication the watch app's own build files.
function compileShared(project, targetUuid, names) {
    const objects = project.hash.project.objects
    const references = Object.entries(objects.PBXFileReference).filter(([key]) => !key.endsWith('_comment'))
    const phaseKey = project.pbxNativeTargetSection()[targetUuid].buildPhases.find(phase => phase.comment === 'Sources').value
    for (const name of names) {
        const reference = references.find(([, file]) => file.path === name || file.path === quoted(name))
        if (!reference) throw new Error(`with-watch: ${name} is not in the watch app`)
        const uuid = project.generateUuid()
        objects.PBXBuildFile[uuid] = { isa: 'PBXBuildFile', fileRef: reference[0], fileRef_comment: name }
        objects.PBXBuildFile[`${uuid}_comment`] = `${name} in Sources`
        objects.PBXSourcesBuildPhase[phaseKey].files.push({ value: uuid, comment: `${name} in Sources` })
    }
}

// The phase that copies a product into its host's bundle: the watch app under the iPhone app's Watch/,
// the complication under the watch app's PlugIns/.
function embed(project, hostUuid, product, { phase, folder, path: destination }) {
    project.addBuildPhase([], 'PBXCopyFilesBuildPhase', phase, hostUuid, folder, destination)
    const phases = project.hash.project.objects.PBXCopyFilesBuildPhase
    const reference = project.pbxNativeTargetSection()[hostUuid].buildPhases.find(entry => entry.comment === phase)
    phases[reference.value].files.push({ value: product.uuid, comment: `${product.basename} in ${phase}` })
    if (!project.pbxBuildFileSection()[product.uuid]) project.addToPbxBuildFileSection(product)
}

// EAS signs each target it is told about, and creates its identifier on the first build.
function withEasTarget(config, targetName, bundleIdentifier, entitlements = {}) {
    const build = config.extra?.eas?.build
    const extensions = build?.experimental?.ios?.appExtensions ?? []
    if (extensions.some(extension => extension.targetName === targetName)) return config
    const appExtensions = [...extensions, { targetName, bundleIdentifier, entitlements }]
    return {
        ...config,
        extra: {
            ...config.extra,
            eas: { ...config.extra?.eas, build: { ...build, experimental: { ...build?.experimental, ios: { ...build?.experimental?.ios, appExtensions } } } },
        },
    }
}

function freshDirectory(directory) {
    fs.rmSync(directory, { recursive: true, force: true })
    fs.mkdirSync(directory, { recursive: true })
}

function writeSources(directory, { companionIdentifier, sources }) {
    freshDirectory(directory)
    for (const source of sources) fs.copyFileSync(path.join(SOURCES_DIRECTORY, source), path.join(directory, source))
    fs.writeFileSync(path.join(directory, INFO_PLIST), infoPlist({ companionIdentifier }))
    fs.writeFileSync(path.join(directory, ENTITLEMENTS), entitlements())
    const icon = path.join(directory, ASSETS, 'AppIcon.appiconset')
    fs.mkdirSync(icon, { recursive: true })
    fs.writeFileSync(path.join(directory, ASSETS, 'Contents.json'), JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2))
    fs.writeFileSync(path.join(icon, 'Contents.json'), JSON.stringify(APP_ICON_CONTENTS, null, 2))
    fs.copyFileSync(path.join(__dirname, '..', 'assets', 'images', 'icon.png'), path.join(icon, 'icon.png'))
}

function writeWidgetSources(directory, { sources }) {
    freshDirectory(directory)
    for (const source of sources) fs.copyFileSync(path.join(WIDGET_SOURCES_DIRECTORY, source), path.join(directory, source))
    fs.writeFileSync(path.join(directory, WIDGETS_INFO_PLIST), widgetsInfoPlist())
    fs.writeFileSync(path.join(directory, WIDGETS_ENTITLEMENTS), entitlements())
}

function withWatch(config) {
    const companionIdentifier = config.ios?.bundleIdentifier
    if (!companionIdentifier) return config
    const bundleIdentifier = `${companionIdentifier}.watchkitapp`
    const widgetsIdentifier = `${bundleIdentifier}.widgets`
    const sources = swiftFiles(SOURCES_DIRECTORY)
    const widgetSources = swiftFiles(WIDGET_SOURCES_DIRECTORY)
    const groups = { 'com.apple.security.application-groups': [APP_GROUP] }

    config = withEasTarget(config, TARGET, bundleIdentifier, groups)
    config = withEasTarget(config, WIDGETS, widgetsIdentifier, groups)
    config = withDangerousMod(config, [
        'ios',
        config => {
            const root = config.modRequest.platformProjectRoot
            writeSources(path.join(root, TARGET), { companionIdentifier, sources })
            writeWidgetSources(path.join(root, WIDGETS), { sources: widgetSources })
            return config
        },
    ])
    return withXcodeProject(config, config => {
        const version = {
            marketingVersion: config.ios?.version ?? config.version ?? '1.0',
            buildNumber: config.ios?.buildNumber ?? '1',
            appleTeamId: config.ios?.appleTeamId,
        }
        config.modResults = addWatchApp(config.modResults, { ...version, bundleIdentifier, sources })
        config.modResults = addWatchWidgets(config.modResults, { ...version, bundleIdentifier: widgetsIdentifier, sources: widgetSources, shared: WIDGET_SHARED_SOURCES })
        return config
    })
}

module.exports = withWatch
module.exports.addWatchApp = addWatchApp
module.exports.addWatchWidgets = addWatchWidgets
