<template>
  <section class="page" :data-module="meta.key">
    <WorkbenchHeader :meta="meta" @create="wb.openCreate()" @export="wb.exportRows()">
      <template #actions><slot name="header-actions" /></template>
    </WorkbenchHeader>

    <StatCards :stats="stats" :status-summary="statusSummary" />

    <slot name="above-filter" />

    <FilterBar
      :fields="wb.filterFields"
      :filters="filters"
      @query="wb.reload()"
      @reset="wb.resetFilters()"
    />

    <slot name="above-table" />

    <EntryTable
      :meta="meta"
      :rows="rows"
      :focused-ids="focusedIds"
      @action="(action, row) => wb.runAction(action, row)"
    >
      <template #cell-note="scope"><slot name="cell-note" v-bind="scope" /></template>
      <template #row-extra="scope"><slot name="row-extra" v-bind="scope" /></template>
    </EntryTable>

    <CreateModal
      :meta="meta"
      :show="showCreate"
      :creating="creating"
      :values="createValues"
      @submit="wb.submitCreate()"
      @cancel="showCreate = false"
    />

    <WorkbenchFooter
      :meta="meta"
      :total="total"
      :receipt="receiptMessage"
      :error="errorMessage"
    />
  </section>
</template>

<script setup lang="ts">
import CreateModal from './components/CreateModal.vue'
import EntryTable from './components/EntryTable.vue'
import FilterBar from './components/FilterBar.vue'
import StatCards from './components/StatCards.vue'
import WorkbenchFooter from './components/WorkbenchFooter.vue'
import WorkbenchHeader from './components/WorkbenchHeader.vue'
import type { useWorkbench } from './useWorkbench'

type Workbench = ReturnType<typeof useWorkbench>

const props = defineProps<{
  wb: Workbench
  focusedIds?: number[]
}>()

// 解构出的 ref 在渲染上下文里自动解包，模板直接用变量名即可。
const {
  meta,
  rows,
  total,
  filters,
  stats,
  statusSummary,
  showCreate,
  creating,
  createValues,
  errorMessage,
  receiptMessage,
} = props.wb
</script>
