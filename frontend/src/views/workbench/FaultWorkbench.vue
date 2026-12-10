<template>
  <WorkbenchShell :wb="wb" :focused-ids="focusedIds">
    <template #header-actions>
      <button class="btn" data-testid="backfill-intake" type="button" @click="backfill">
        从已确认报告补齐核查
      </button>
    </template>

    <template #above-table>
      <section class="provenance-panel" data-testid="fault-provenance-panel">
        <h3>来源辨认</h3>
        <p class="page-desc">
          同一内部编号下区分现场登记的原已有故障与依据巡线报告追加的核查；补齐只新增记录，不覆写原故障的确认。
        </p>
        <table class="data-table">
          <thead>
            <tr><th>内部编号</th><th>原已有故障</th><th>依据报告追加的核查</th></tr>
          </thead>
          <tbody>
            <tr v-for="group in provenanceGroups" :key="group.internalNumber" :data-testid="`provenance-${group.internalNumber}`">
              <td>F-{{ group.internalNumber }}</td>
              <td>
                <span v-for="fault in group.original" :key="fault.id" class="origin-tag">
                  {{ fault['登记编号'] }}（{{ fault.status }}）
                </span>
                <span v-if="!group.original.length" class="page-desc">无</span>
              </td>
              <td>
                <span v-for="fault in group.intakes" :key="fault.id" class="intake-tag">
                  {{ fault['登记编号'] }}（{{ fault.status }}，来源 {{ fault[SOURCE_REPORT_CODE_FIELD] }}）
                </span>
                <span v-if="!group.intakes.length" class="page-desc">无</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>

    <template #cell-note="{ row, column }">
      <span v-if="column === '附注' && isIntake(row)" class="intake-badge" :data-testid="`intake-badge-${row.id}`">
        依据报告 {{ row[SOURCE_REPORT_CODE_FIELD] }} 追加
      </span>
      <span v-else-if="column === '附注' && !isIntake(row)" class="origin-badge">现场原登记</span>
    </template>

    <template #row-extra="{ row }">
      <details class="log-details" :data-testid="`logs-${row.id}`">
        <summary class="link">动作回执（{{ row.actionLogs?.length ?? 0 }}）</summary>
        <ul class="log-list">
          <li v-for="(log, index) in row.actionLogs ?? []" :key="index" class="log-item">
            <strong>{{ log.action }}</strong>：{{ log.message }}
            <span class="page-desc">{{ log.at }}</span>
          </li>
          <li v-if="!(row.actionLogs?.length)" class="page-desc">暂无动作记录</li>
        </ul>
      </details>
    </template>
  </WorkbenchShell>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { backfillFaultIntakes, isIntakeFault, SOURCE_REPORT_CODE_FIELD } from '@/api/workbench-service'
import { groupFaultsByInternalNumber } from '@/domain/report-intake'
import type { EntryRow } from '@/data/types'
import WorkbenchShell from './WorkbenchShell.vue'
import { useWorkbench } from './useWorkbench'

const props = defineProps<{ moduleKey: string }>()
const wb = useWorkbench(props.moduleKey)
const route = useRoute()

const focusedIds = computed(() => {
  const raw = route.query.focus
  if (!raw) return []
  const values = Array.isArray(raw) ? raw : [raw]
  return values.map((value) => Number(value)).filter((value) => !Number.isNaN(value))
})

// 依赖 wb.rows：动作流转/补齐触发 reload 后，来源辨认随之重算。
const provenanceGroups = computed(() => {
  const groups = groupFaultsByInternalNumber(wb.rows.value)
  return [...groups.entries()].map(([internalNumber, group]) => ({ internalNumber, ...group }))
})

function isIntake(row: EntryRow): boolean {
  return isIntakeFault(row)
}

async function backfill() {
  wb.errorMessage.value = ''
  const result = backfillFaultIntakes()
  await wb.reload()
  if (result.created.length) {
    wb.receiptMessage.value = `已补齐 ${result.created.length} 条故障核查：${result.created
      .map((item) => item.code)
      .join('、')}`
  } else {
    wb.receiptMessage.value = '没有需要补齐的已确认报告事项'
  }
}
</script>

<style scoped>
.provenance-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  margin-bottom: 14px;
}
.provenance-panel h3 {
  margin: 0 0 6px;
  font-size: 15px;
}
.origin-tag,
.intake-tag {
  display: inline-block;
  margin: 2px 6px 2px 0;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
}
.origin-tag {
  background: #e6ede7;
}
.intake-tag {
  background: #fdf0dc;
}
.intake-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #fdf0dc;
  font-size: 12px;
}
.origin-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #e6ede7;
  font-size: 12px;
}
.log-details {
  display: inline-block;
}
.log-list {
  margin: 6px 0 0;
  padding-left: 18px;
  font-size: 12px;
  white-space: normal;
}
.log-item {
  margin-bottom: 4px;
}
</style>
