<script setup lang="ts">
const { data } = await useBff<{ title: string, lang: string }>('/documents/terms/')
const { error } = await useBff('/documents/missing/')
const { data: dashboard } = await useFetch<{ user: { name: string } }>('/api/dashboard')
</script>

<template>
  <main>
    <p id="title">
      {{ data?.title }}
    </p>
    <p id="lang">
      {{ data?.lang }}
    </p>
    <p id="error-status">
      {{ error?.statusCode }}
    </p>
    <p id="dashboard">
      {{ dashboard?.user.name }}
    </p>
  </main>
</template>
