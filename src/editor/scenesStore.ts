import { defineStore } from 'pinia'
import { watch } from 'vue'
import { useEditorStore } from './store'
import {
  createEmptyScene,
  deleteScene,
  ensureActiveScene,
  getScene,
  listSceneMeta,
  putScene,
  setLastSceneId,
  type SceneMeta,
} from '../storage/scenes'

const AUTOSAVE_MS = 400

export const useScenesStore = defineStore('scenes', {
  state: () => ({
    ready: false,
    activeId: null as string | null,
    activeName: 'Untitled',
    list: [] as SceneMeta[],
    saving: false,
  }),

  getters: {
    sortedList(state): SceneMeta[] {
      // Stable order by creation time — selecting/saving must not reshuffle.
      return [...state.list].sort((a, b) => b.createdAt - a.createdAt)
    },
  },

  actions: {
    async init() {
      if (this.ready) return
      const doc = await ensureActiveScene()
      const editor = useEditorStore()
      editor.loadSceneSnapshot(doc)
      this.activeId = doc.id
      this.activeName = doc.name
      this.list = await listSceneMeta()
      this.ready = true
      this.startAutosave()
    },

    async refreshList() {
      this.list = await listSceneMeta()
    },

    startAutosave() {
      const editor = useEditorStore()
      let timer: ReturnType<typeof setTimeout> | null = null

      watch(
        () => [editor.elements, editor.camera, editor.defaults, this.activeName] as const,
        () => {
          if (!this.ready || !this.activeId) return
          if (timer) clearTimeout(timer)
          timer = setTimeout(() => {
            void this.saveActive()
          }, AUTOSAVE_MS)
        },
        { deep: true },
      )

      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void this.saveActive()
      })
      window.addEventListener('beforeunload', () => {
        void this.saveActive()
      })
    },

    async saveActive() {
      if (!this.activeId) return
      const editor = useEditorStore()
      this.saving = true
      try {
        const snap = editor.snapshotScene()
        const existing = await getScene(this.activeId)
        const now = Date.now()
        await putScene({
          id: this.activeId,
          name: this.activeName,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          elements: snap.elements,
          camera: snap.camera,
          defaults: snap.defaults,
        })
        await setLastSceneId(this.activeId)
        await this.refreshList()
      } finally {
        this.saving = false
      }
    },

    async openScene(id: string) {
      if (id === this.activeId) return
      await this.saveActive()
      const doc = await getScene(id)
      if (!doc) return
      const editor = useEditorStore()
      editor.loadSceneSnapshot(doc)
      this.activeId = doc.id
      this.activeName = doc.name
      await setLastSceneId(doc.id)
      await this.refreshList()
    },

    async createScene(name = 'Untitled') {
      await this.saveActive()
      const doc = createEmptyScene(name)
      await putScene(doc)
      const editor = useEditorStore()
      editor.loadSceneSnapshot(doc)
      this.activeId = doc.id
      this.activeName = doc.name
      await setLastSceneId(doc.id)
      await this.refreshList()
    },

    async renameActive(name: string) {
      const trimmed = name.trim() || 'Untitled'
      this.activeName = trimmed
      await this.saveActive()
    },

    async renameScene(id: string, name: string) {
      const trimmed = name.trim() || 'Untitled'
      const doc = await getScene(id)
      if (!doc) return
      doc.name = trimmed
      await putScene(doc)
      if (id === this.activeId) this.activeName = trimmed
      await this.refreshList()
    },

    async removeScene(id: string) {
      const wasActive = id === this.activeId
      await deleteScene(id)
      await this.refreshList()

      if (!wasActive) return

      if (this.list.length === 0) {
        await this.createScene('Untitled')
        return
      }

      const next = this.sortedList[0]
      const doc = await getScene(next.id)
      if (!doc) {
        await this.createScene('Untitled')
        return
      }
      const editor = useEditorStore()
      editor.loadSceneSnapshot(doc)
      this.activeId = doc.id
      this.activeName = doc.name
      await setLastSceneId(doc.id)
    },

    async duplicateScene(id: string) {
      if (this.activeId === id) {
        await this.saveActive()
      }
      const src = await getScene(id)
      if (!src) return
      const copy = createEmptyScene(`${src.name} copy`)
      copy.elements = JSON.parse(JSON.stringify(src.elements)) as typeof src.elements
      copy.camera = { ...src.camera }
      copy.defaults = { ...src.defaults }
      await putScene(copy)
      const editor = useEditorStore()
      editor.loadSceneSnapshot(copy)
      this.activeId = copy.id
      this.activeName = copy.name
      await setLastSceneId(copy.id)
      await this.refreshList()
    },

    async duplicateActive() {
      if (!this.activeId) return
      await this.duplicateScene(this.activeId)
    },
  },
})
