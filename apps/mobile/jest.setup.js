// Reanimated needs its native worklets runtime, which Jest does not have; its own mock leaves out
// `useReducedMotion`, which the HITL pager reads, gives a new animated ref at
// every render and no shared value out of `makeMutable`.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'))
jest.mock('react-native-reanimated', () => {
    const mock = require('react-native-reanimated/mock')
    return { ...mock, useReducedMotion: () => false, useAnimatedRef: () => require('react').useRef(null), makeMutable: mock.useSharedValue }
})

// The screens read their strings through use-intl. Tests render them without the root provider, in
// English, the language their assertions are written in.
jest.mock('use-intl', () => {
    const actual = jest.requireActual('use-intl')
    const { messagesFor } = require('./src/i18n/messages')
    const messages = messagesFor('en')
    return {
        ...actual,
        useLocale: () => 'en',
        useTranslations: namespace => actual.createTranslator({ locale: 'en', messages, namespace }),
    }
})

// The recorder is a native module: its class reads a prototype Jest has nothing to build from, and
// loading it fails before a single test runs. Nothing here records, so the shape is enough.
jest.mock('expo-audio', () => ({
    RecordingPresets: { HIGH_QUALITY: {} },
    requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
    setAudioModeAsync: jest.fn(async () => {}),
    useAudioRecorder: () => ({ uri: 'file:///recording.m4a', record: jest.fn(), stop: jest.fn(async () => {}), prepareToRecordAsync: jest.fn(async () => {}), getStatus: () => ({ metering: -60, durationMillis: 0 }), getAvailableInputs: () => [], setInput: jest.fn() }),
    useAudioPlayer: () => ({ play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => {}), remove: jest.fn() }),
    useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0, isLoaded: false }),
}))

// The haptics are native calls: Jest's automock leaves out AndroidHaptics and the system feedback the
// Android twin plays, so the whole module is stubbed with its real enums.
jest.mock('expo-haptics', () => ({
    ...jest.requireActual('expo-haptics'),
    selectionAsync: jest.fn(async () => {}),
    impactAsync: jest.fn(async () => {}),
    notificationAsync: jest.fn(async () => {}),
    performAndroidHapticsAsync: jest.fn(async () => {}),
}))

// The web view is a native module Jest cannot register, and every message may hold a published page
// that renders one: it renders nothing in tests.
jest.mock('react-native-webview', () => ({ WebView: () => null }))

// Jest cannot load expo-router (its navigators ship as ESM), and every link opened from a message may
// push Rerun's browser: the router is stubbed for every test, and a test that checks navigation mocks
// its own. A screen read again on focus reads once, as on its first showing.
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }, useFocusEffect: effect => jest.requireActual('react').useEffect(effect, [effect]) }))
