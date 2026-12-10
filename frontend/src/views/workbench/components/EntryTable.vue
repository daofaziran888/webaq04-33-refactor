<template>
  <div class="table-scroll"><table class="data-table">
    <thead>
      <tr>
        <th v-for="column in meta.fields" :key="column">{{ column }}</th>
        <th>当前状态</th>
        <th>可执行动作</th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="row in rows"
        :key="String(row.id)"
        :data-testid="`row-${row.id}`"
        :data-status="String(row.status)"
        :class="{ 'row-focused': focusedIds.includes(Number(row.id)) }"
      >
        <td v-for="column in meta.fields" :key="column">
          {{ row[column] ?? '—' }}
          <slot name="cell-note" :row="row" :column="column" />
        </td>
        <td>{{ row.status }}</td>
        <td class="row-actions">
          <button
            v-for="action in meta.actions"
            :key="action"
            class="link"
            type="button"
            :data-testid="`action-${row.id}-${action}`"
            @click="$emit('action', action, row)"
          >
            {{ action }}
          </button>
          <slot name="row-extra" :row="row" />
        </td>
      </tr>
      <tr v-if="!rows.length">
        <td :colspan="meta.fields.length + 2" class="empty-state">
          暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
        </td>
      </tr>
    </tbody>
  </table></div>
</template>

<script setup lang="ts">
import type { EntryRow, ModuleMeta } from '@/data/types'

withDefaults(
  defineProps<{
    meta: ModuleMeta
    rows: EntryRow[]
    focusedIds?: number[]
  }>(),
  { focusedIds: () => [] },
)
defineEmits<{ (event: 'action', action: string, row: EntryRow): void }>()
</script>

<style scoped>
.row-focused {
  outline: 2px solid #ab6e29;
  outline-offset: -2px;
}
</style>
