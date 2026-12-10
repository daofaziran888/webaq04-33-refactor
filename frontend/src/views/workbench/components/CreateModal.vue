<template>
  <div v-if="show" class="modal-backdrop" data-testid="create-modal">
    <form class="modal" @submit.prevent="$emit('submit')">
      <h3>登记{{ meta.entity }}</h3>
      <label v-for="field in meta.fields" :key="field" class="create-field">
        <span>{{ field }}</span>
        <input
          v-model="values[field]"
          :data-testid="`create-${field}`"
          :required="meta.fields.slice(0, 3).includes(field)"
        />
      </label>
      <div class="page-actions">
        <button class="btn" type="button" @click="$emit('cancel')">取消</button>
        <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
          {{ creating ? '提交中…' : '确认登记' }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import type { ModuleMeta } from '@/data/types'

defineProps<{
  meta: ModuleMeta
  show: boolean
  creating: boolean
  values: Record<string, string>
}>()
defineEmits<{ (event: 'submit'): void; (event: 'cancel'): void }>()
</script>
