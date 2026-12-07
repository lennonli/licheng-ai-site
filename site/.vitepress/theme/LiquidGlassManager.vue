<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRoute } from 'vitepress'
import { LiquidGlassController } from './liquid-glass'

const route = useRoute()
let controller: LiquidGlassController | null = null

onMounted(() => {
  controller = new LiquidGlassController()
  controller.start()
})

watch(
  () => route.path,
  async () => {
    await nextTick()
    controller?.scheduleScan()
  }
)

onBeforeUnmount(() => {
  controller?.destroy()
  controller = null
})
</script>

<template>
  <span class="lc-liquid-glass-host" aria-hidden="true" />
</template>
