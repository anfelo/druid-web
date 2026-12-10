import { createApp } from 'vue'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import App from './App.vue'
import { bootstrapTheme, useThemeStore } from './editor/themeStore'

import 'primevue/resources/primevue.min.css'
import 'primeicons/primeicons.css'
import '@fontsource/shantell-sans/400.css'
import './assets/fonts/fonts.css'
import './style.css'
import { DEFAULT_TEXT_FONT, EXCALIFONT_FONT, MONO_FONT, SANS_FONT, VIRGIL_FONT } from './core/text/fonts'

bootstrapTheme()

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(PrimeVue, { ripple: true })
app.directive('tooltip', Tooltip)

async function boot() {
  useThemeStore(pinia)

  // Ensure Canvas2D text atlas and the DOM editor resolve the same face.
  if (document.fonts) {
    try {
      await Promise.all([DEFAULT_TEXT_FONT, EXCALIFONT_FONT, VIRGIL_FONT, SANS_FONT, MONO_FONT].map(font => document.fonts.load(`400 20px ${font}`)))
      await document.fonts.ready
    } catch {
      // proceed with fallbacks
    }
  }
  app.mount('#app')
}

void boot()
