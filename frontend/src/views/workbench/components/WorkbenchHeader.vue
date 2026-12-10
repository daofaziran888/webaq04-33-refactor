<template>
  <header class="page-head">
    <div>
      <h2>{{ meta.name }}</h2>
      <p class="page-desc">{{ meta.desc }}</p>
    </div>
    <div class="page-actions">
      <button class="btn primary" data-testid="open-create" type="button" @click="$emit('create')">
        登记{{ meta.entity }}
      </button>
      <button class="btn" data-testid="export" type="button" @click="$emit('export')">
        导出{{ meta.name }}清单
      </button>
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
import type { ModuleMeta } from '@/data/types'

defineProps<{ meta: ModuleMeta }>()
defineEmits<{ (event: 'create'): void; (event: 'export'): void }>()
</script>
