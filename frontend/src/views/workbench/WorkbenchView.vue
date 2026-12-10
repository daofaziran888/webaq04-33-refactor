<template>
  <FaultWorkbench v-if="moduleKey === 'fault'" :module-key="moduleKey" />
  <ReportWorkbench v-else-if="moduleKey === 'report'" :module-key="moduleKey" />
  <GenericWorkbench v-else :module-key="moduleKey" />
</template>

<script setup lang="ts">
import FaultWorkbench from './FaultWorkbench.vue'
import GenericWorkbench from './GenericWorkbench.vue'
import ReportWorkbench from './ReportWorkbench.vue'

defineProps<{ moduleKey: string }>()
</script>
