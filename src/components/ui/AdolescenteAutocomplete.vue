<script setup lang="ts">
import { computed, ref, watch } from 'vue'

export interface AdolescenteSugerencia { id: number; nombre: string; ced: string; detalle?: string }
const props = withDefaults(defineProps<{ registros: AdolescenteSugerencia[]; minimo?: number; disabled?: boolean }>(), { minimo: 2, disabled: false })
const emit = defineEmits<{ seleccionar: [item: AdolescenteSugerencia] }>()
const texto = ref(''); const abierto = ref(false); const cargando = ref(false); const indice = ref(-1)
let temporizador: ReturnType<typeof setTimeout> | undefined
const normalizar = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const sugerencias = computed(() => {
  const q = normalizar(texto.value)
  if (q.length < props.minimo) return []
  return props.registros.filter(r => normalizar(`${r.nombre} ${r.ced} ${r.id}`).includes(q)).slice(0, 10)
})
watch(texto, () => { clearTimeout(temporizador); cargando.value = true; abierto.value = texto.value.trim().length >= props.minimo; indice.value = -1; temporizador = setTimeout(() => { cargando.value = false }, 300) })
function seleccionar(item: AdolescenteSugerencia) { emit('seleccionar', item); texto.value = `${item.nombre} · ${item.ced}`; abierto.value = false }
function teclado(e: KeyboardEvent) { if (!abierto.value || !sugerencias.value.length) return; if (e.key === 'ArrowDown') { e.preventDefault(); indice.value = Math.min(indice.value + 1, sugerencias.value.length - 1) } else if (e.key === 'ArrowUp') { e.preventDefault(); indice.value = Math.max(indice.value - 1, 0) } else if (e.key === 'Enter' && indice.value >= 0) { e.preventDefault(); seleccionar(sugerencias.value[indice.value]) } else if (e.key === 'Escape') abierto.value = false }
</script>
<template>
  <div class="autocomplete">
    <label class="sr-only" for="adolescente-autocomplete">Buscar adolescente</label>
    <input id="adolescente-autocomplete" v-model="texto" :disabled="disabled" class="f-ctl" role="combobox" :aria-expanded="abierto" aria-autocomplete="list" aria-controls="adolescente-sugerencias" placeholder="Buscar por nombre, apellido, identificación o ID…" @keydown="teclado" @focus="abierto = texto.length >= minimo" />
    <div v-if="abierto" id="adolescente-sugerencias" class="sugerencias" role="listbox">
      <p v-if="cargando" class="estado">Buscando…</p>
      <p v-else-if="!sugerencias.length" class="estado">Sin coincidencias autorizadas.</p>
      <button v-for="(item, i) in sugerencias" v-else :key="item.id" type="button" role="option" :aria-selected="i === indice" :class="{ activo: i === indice }" @mousedown.prevent="seleccionar(item)"><b>{{ item.nombre }}</b><span>{{ item.ced }} · #{{ item.id }}<template v-if="item.detalle"> · {{ item.detalle }}</template></span></button>
    </div>
  </div>
</template>
<style scoped>.autocomplete{position:relative}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.sugerencias{position:absolute;z-index:20;top:calc(100% + 4px);width:100%;max-height:260px;overflow:auto;border:1px solid var(--color-border);border-radius:var(--radius-md);background:var(--color-surface);box-shadow:var(--shadow-md)}button,.estado{display:grid;width:100%;gap:2px;padding:10px 12px;border:0;background:transparent;text-align:left;color:var(--color-text-primary);font:inherit}button:hover,button.activo{background:var(--color-info-bg)}button span,.estado{font-size:12px;color:var(--color-text-muted)}</style>
