import { computed, onMounted, ref } from 'vue'

import {
  downloadEntries,
  listEntries,
  moduleMeta,
} from '@/api/local-service'
import { createEntry, runAction as applyAction } from '@/api/workbench-service'
import type { ActionResult, EntryRow } from '@/data/types'

/**
 * 工作台共享页面操作：列表装载、筛选、登记、动作流转、导出全部收拢到这里，
 * 各模块页面（通用工作台 / 巡线报告 / 故障定位）只组合本函数，不再各写一遍。
 */
export function useWorkbench(moduleKey: string) {
  const meta = moduleMeta(moduleKey)
  const rows = ref<EntryRow[]>([])
  const total = ref(0)
  const errorMessage = ref('')
  const receiptMessage = ref('')
  const lastResult = ref<ActionResult | null>(null)
  const filters = ref<Record<string, string>>({})
  const filterFields = meta.fields.slice(0, 3)
  const showCreate = ref(false)
  const creating = ref(false)
  const createValues = ref<Record<string, string>>({})

  const stats = computed(() => [
    { label: meta.metrics[0], value: total.value },
    { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
    {
      label: meta.metrics[2],
      value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
    },
  ])

  const statusSummary = computed(() =>
    meta.statuses.map((status) => ({
      status,
      count: rows.value.filter((row) => String(row.status) === status).length,
    })),
  )

  function resetFilters() {
    filters.value = {}
    void reload()
  }

  async function exportRows() {
    errorMessage.value = ''
    try {
      await downloadEntries(meta.key, filters.value)
    } catch (error) {
      errorMessage.value = error instanceof Error ? error.message : '导出失败'
    }
  }

  function openCreate() {
    createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
    errorMessage.value = ''
    showCreate.value = true
  }

  async function submitCreate() {
    creating.value = true
    errorMessage.value = ''
    try {
      const result = await createEntry(meta.key, createValues.value)
      if (!result.ok) throw new Error(result.message)
      showCreate.value = false
      await reload()
    } catch (error) {
      errorMessage.value = error instanceof Error ? error.message : '登记失败'
    } finally {
      creating.value = false
    }
  }

  async function runAction(action: string, row: EntryRow): Promise<ActionResult> {
    errorMessage.value = ''
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) {
      errorMessage.value = result.message
      return result
    }
    receiptMessage.value = result.message
    lastResult.value = result
    await reload()
    return result
  }

  let requestNumber = 0
  async function reload() {
    const current = ++requestNumber
    errorMessage.value = ''
    try {
      const payload = await listEntries(meta.key, filters.value)
      if (current !== requestNumber) return
      rows.value = payload.items
      total.value = payload.total
    } catch (error) {
      if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
    }
  }

  onMounted(reload)

  return {
    meta,
    rows,
    total,
    filters,
    filterFields,
    stats,
    statusSummary,
    showCreate,
    creating,
    createValues,
    errorMessage,
    receiptMessage,
    lastResult,
    reload,
    resetFilters,
    exportRows,
    openCreate,
    submitCreate,
    runAction,
  }
}
