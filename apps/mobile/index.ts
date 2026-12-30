import 'expo-router/entry'

// Android wakes the closed app without rendering a screen, and expo-router reads no route before it
// renders one: a task declared from the root layout would not exist there.
import '@/health/keep-synced'
