<template>
  <div class="stat-row">
    <article v-for="item in stats" :key="item.label" class="stat-card">
      <span class="stat-label">{{ item.label }}</span>
      <strong class="stat-value">{{ item.value }}</strong>
    </article>
  </div>

  <p class="status-legend">
    <span v-for="item in statusSummary" :key="item.status" class="legend-item">
      {{ item.status }}：{{ item.count }}
    </span>
  </p>
</template>

<script setup lang="ts">
defineProps<{
  stats: { label: string; value: number }[]
  statusSummary: { status: string; count: number }[]
}>()
</script>
