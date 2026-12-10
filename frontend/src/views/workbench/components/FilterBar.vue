<template>
  <form class="filter-bar" @submit.prevent="$emit('query')">
    <label v-for="field in fields" :key="field" class="filter-item">
      <span>{{ field }}</span>
      <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
    </label>
    <button class="btn" data-testid="query" type="submit">查询</button>
    <button class="btn ghost" data-testid="reset" type="button" @click="$emit('reset')">重置条件</button>
  </form>
</template>

<script setup lang="ts">
defineProps<{
  fields: string[]
  filters: Record<string, string>
}>()
defineEmits<{ (event: 'query'): void; (event: 'reset'): void }>()
</script>
