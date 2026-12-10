<template>
  <WorkbenchShell :wb="wb" />
</template>

<script setup lang="ts">
import WorkbenchShell from './WorkbenchShell.vue'
import { useWorkbench } from './useWorkbench'

const props = defineProps<{ moduleKey: string }>()
const wb = useWorkbench(props.moduleKey)
</script>
