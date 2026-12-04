<script setup lang="ts">
const model = defineModel<{ exacta: number | null; minima: number | null; maxima: number | null }>({ required: true })
function numero(value: Event): number | null {
  const texto = (value.target as HTMLInputElement).value.trim()
  if (!texto) return null
  const n = Number(texto)
  return Number.isInteger(n) && n >= 0 ? n : null
}
</script>

<template>
  <fieldset class="edad-filter">
    <legend>Edad cumplida</legend>
    <label>Exacta
      <input :value="model.exacta ?? ''" type="number" min="0" max="120" @input="model.exacta = numero($event)" />
    </label>
    <label>Mínima
      <input :value="model.minima ?? ''" type="number" min="0" max="120" @input="model.minima = numero($event)" />
    </label>
    <label>Máxima
      <input :value="model.maxima ?? ''" type="number" min="0" max="120" @input="model.maxima = numero($event)" />
    </label>
  </fieldset>
</template>

<style scoped>
.edad-filter{display:flex;align-items:end;gap:8px;margin:0;border:0;padding:0;color:var(--color-text-secondary);font-size:12px}.edad-filter legend{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}label{display:grid;gap:3px}input{width:66px;padding:7px;border:1px solid var(--color-border);border-radius:var(--radius-sm);background:var(--color-surface);color:inherit;font:inherit}@media(max-width:700px){.edad-filter{width:100%;justify-content:space-between}}
</style>
