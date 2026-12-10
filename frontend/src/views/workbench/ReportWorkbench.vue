<template>
  <WorkbenchShell :wb="wb">
    <template #above-table>
      <section class="intake-panel" data-testid="report-intake-panel">
        <h3>故障受理依据</h3>
        <p class="page-desc">
          只有已确认且记录断缆类问题的报告才会被故障定位工作台受理；草稿或待确认报告不能作为故障依据。
        </p>
        <table class="data-table">
          <thead>
            <tr><th>报告编号</th><th>状态</th><th>发现问题</th><th>受理情况</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in intakeRows" :key="item.report.id" :data-testid="`intake-row-${item.report.id}`">
              <td>{{ item.report['登记编号'] }}</td>
              <td>{{ item.report.status }}</td>
              <td>{{ item.report['发现问题'] }}</td>
              <td :class="item.status.acceptable ? '' : 'error-text'">{{ item.status.reason }}</td>
              <td>
                <RouterLink
                  v-if="item.status.intake"
                  class="link nav-link"
                  :to="`/fault?focus=${item.status.intake.id}`"
                  :data-testid="`goto-fault-${item.report.id}`"
                >
                  查看对应故障 {{ item.status.intake.code }}
                </RouterLink>
                <span v-else class="page-desc">暂未受理</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>

    <template #row-extra="{ row }">
      <RouterLink
        v-if="intakeOf(row.id)"
        class="link nav-link"
        :to="`/fault?focus=${intakeOf(row.id)!.id}`"
        :data-testid="`row-goto-fault-${row.id}`"
      >
        查看对应故障
      </RouterLink>
    </template>
  </WorkbenchShell>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { getReportIntakeStatus } from '@/api/workbench-service'
import WorkbenchShell from './WorkbenchShell.vue'
import { useWorkbench } from './useWorkbench'

const props = defineProps<{ moduleKey: string }>()
const wb = useWorkbench(props.moduleKey)

const intakeRows = computed(() =>
  wb.rows.value.map((report) => ({
    report,
    status: getReportIntakeStatus(Number(report.id)),
  })),
)

function intakeOf(reportId: number | string) {
  return getReportIntakeStatus(Number(reportId)).intake
}
</script>

<style scoped>
.intake-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  margin-bottom: 14px;
}
.intake-panel h3 {
  margin: 0 0 6px;
  font-size: 15px;
}
.nav-link {
  text-decoration: none;
  white-space: nowrap;
}
</style>
