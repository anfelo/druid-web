<script setup lang="ts">
import { computed } from 'vue'
import Toolbar from './ui/Toolbar.vue'
import PropertyPanel from './ui/PropertyPanel.vue'
import CanvasHost from './ui/CanvasHost.vue'
import CanvasFooter from './ui/CanvasFooter.vue'
import SceneSidebar from './ui/SceneSidebar.vue'
import { useEditorStore } from './editor/store'

const store = useEditorStore()

const DRAW_TOOLS = new Set(['rect', 'diamond', 'ellipse', 'line', 'arrow', 'pen', 'text'])

const showSidebar = computed(() => {
  if (store.presenting) return false
  const tool = store.activeTool
  if (tool === 'hand') return false
  if (DRAW_TOOLS.has(tool)) return true
  return tool === 'select' && store.selectedIds.length > 0
})
</script>

<template>
  <div class="app">
    <div class="workspace">
      <SceneSidebar v-if="!store.presenting" />
      <div class="canvas-stage">
        <Toolbar v-if="!store.presenting" />
        <CanvasHost />
        <CanvasFooter v-if="!store.presenting" />
      </div>
    </div>
    <PropertyPanel v-if="showSidebar" />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--surface-ground, #f8f9fa);
}

.workspace {
  display: flex;
  flex: 1;
  min-height: 0;
  height: 100%;
}

.canvas-stage {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
}
</style>
