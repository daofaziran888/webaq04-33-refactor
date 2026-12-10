<template>
  <footer class="page-foot">
    <span>共 {{ total }} 条{{ meta.name }}记录</span>
    <span v-if="receipt" class="receipt-text" data-testid="action-receipt">{{ receipt }}</span>
    <span v-if="error" class="error-text" data-testid="action-error">{{ error }}</span>
  </footer>
</template>

<script setup lang="ts">
import type { ModuleMeta } from '@/data/types'

defineProps<{
  meta: ModuleMeta
  total: number
  receipt: string
  error: string
}>()
</script>

<style scoped>
.receipt-text {
  color: #175849;
}
</style>
