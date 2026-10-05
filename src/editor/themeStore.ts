import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import auraLightNoir from 'primevue/resources/themes/aura-light-noir/theme.css?url'
import auraDarkNoir from 'primevue/resources/themes/aura-dark-noir/theme.css?url'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'druid.theme'
const THEME_LINK_ID = 'druid-primevue-theme'

const THEME_HREF: Record<ResolvedTheme, string> = {
  light: auraLightNoir,
  dark: auraDarkNoir,
}

function readStoredPreference(): ThemePreference {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  return 'system'
}

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === 'system' ? getSystemTheme() : preference
}

function applyResolvedTheme(resolved: ResolvedTheme) {
  let link = document.getElementById(THEME_LINK_ID) as HTMLLinkElement | null
  if (!link) {
    link = document.createElement('link')
    link.id = THEME_LINK_ID
    link.rel = 'stylesheet'
    document.head.appendChild(link)
  }
  if (link.getAttribute('href') !== THEME_HREF[resolved]) {
    link.href = THEME_HREF[resolved]
  }
  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved
}

/** Apply theme before Vue mounts to avoid a flash of the wrong palette. */
export function bootstrapTheme() {
  applyResolvedTheme(resolveTheme(readStoredPreference()))
}

export const useThemeStore = defineStore('theme', () => {
  const preference = ref<ThemePreference>(readStoredPreference())
  const systemTheme = ref<ResolvedTheme>(getSystemTheme())

  const resolved = computed<ResolvedTheme>(() =>
    preference.value === 'system' ? systemTheme.value : preference.value,
  )

  function setPreference(next: ThemePreference) {
    preference.value = next
  }

  watch(
    preference,
    (value) => {
      localStorage.setItem(STORAGE_KEY, value)
    },
    { immediate: true },
  )

  watch(
    resolved,
    (value) => {
      applyResolvedTheme(value)
    },
    { immediate: true },
  )

  if (typeof window !== 'undefined') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      systemTheme.value = getSystemTheme()
    }
    mq.addEventListener('change', onChange)
  }

  return {
    preference,
    resolved,
    setPreference,
  }
})
