<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue'
import { useAuth } from '../composables/useAuth'
import { useCatalogos } from '../composables/useCatalogos'
import { useToast } from '../composables/useToast'
import { adolescenteService } from '../services/adolescente.service'
import { expedienteService } from '../services/expediente.service'
import { roleKey, type RoleKey } from '../router/access'
import api from '../services/api'
import { descargarInformeXlsx, type FilaInforme } from '../utils/exportarInformeXlsx'
import { ENDPOINTS, USE_MOCK } from '../services/backend-contract'
import { listaDe } from '../services/response'

const { uzdis, cargarCatalogos } = useCatalogos()
const { user } = useAuth()
const toast = useToast()

type AdolRow = Awaited<ReturnType<typeof adolescenteService.getAll>>[number]
type ExpeRow = Awaited<ReturnType<typeof expedienteService.getAll>>[number]

interface RepresentanteRow {
  id: number
  parentesco?: string
  uzdi_id?: number
  creado_en?: string
  activo?: boolean
}
interface TallerRow {
  id: number
  nombre: string
  fecha: string
  uzdi_id?: number
  activo?: boolean
}
interface AsistenciaRow {
  tall_id: number
  tipo_asistente: 'adolescente' | 'representante'
  asistio: boolean
  uzdi_id?: number
  estado?: boolean
}
interface MedidaExpedienteRow {
  id: number
  expe_id: number
  fecha_inicio: string
  fecha_fin?: string | null
  estado_cumplimiento?: string
  estado?: boolean
  medida?: { nombre?: string }
}

const adolescentes = ref<AdolRow[]>([])
const expedientes  = ref<ExpeRow[]>([])
const representantes = ref<RepresentanteRow[]>([])
const talleres = ref<TallerRow[]>([])
const asistencias = ref<AsistenciaRow[]>([])
const medidasExpediente = ref<MedidaExpedienteRow[]>([])
const loadingData  = ref(true)
const generated    = ref(false)
const errorCarga   = ref('')

const rol = computed(() => roleKey((user.value?.['ui_role_id'] as number | undefined) ?? null))
// Un alcance técnico SADM no equivale automáticamente a lectura nacional.
const esAccesoGlobal = computed(() => USE_MOCK
  ? (rol.value === 'superadmin' || rol.value === 'admin')
  : String(user.value?.['alcance'] ?? '') === 'nacional')
const uzdiUsuarioId = computed(() => (user.value?.['uzdi_id'] as number | undefined) ?? null)

const REPORTES_POR_ROL: Record<RoleKey, string[]> = {
  superadmin: [
    'Estadístico general', 'Adolescentes activos', 'Medidas socioeducativas',
    'Expedientes', 'Expedientes por UZDI', 'Revisiones y seguimiento',
    'Infracciones',
  ],
  admin: [
    'Estadístico general', 'Adolescentes activos', 'Medidas socioeducativas',
    'Expedientes', 'Expedientes por UZDI', 'Revisiones y seguimiento',
    'Infracciones',
  ],
  coordinador: [
    'Estadístico general', 'Adolescentes activos', 'Medidas socioeducativas',
    'Expedientes', 'Expedientes por UZDI', 'Revisiones y seguimiento',
    'Participación en talleres',
  ],
  tsocial: ['Estadístico general', 'Adolescentes activos', 'Familias y representantes', 'Expedientes'],
  psicologo: ['Participación en talleres'],
  educador: ['Participación en talleres', 'Adolescentes activos'],
  juridico: ['Expedientes', 'Expedientes por UZDI', 'Medidas socioeducativas', 'Revisiones y seguimiento', 'Infracciones'],
  usuario: [],
}

const tiposDisponibles = computed(() => REPORTES_POR_ROL[rol.value] ?? [])

const hoyISO = () => new Date().toISOString().slice(0, 10)
const inicioAnio = () => `${new Date().getFullYear()}-01-01`
const zonaUsuario = computed(() => uzdis.value.find(u => u.id === uzdiUsuarioId.value)?.nombre ?? '')

const defaultForm = {
  tipo: '',
  periodo: 'Anual',
  zona: '',
  fechaDesde: inicioAnio(),
  fechaHasta: hoyISO(),
  formato: 'PDF',
}
const form = reactive({ ...defaultForm })

const uzdiOptions = computed(() =>
  esAccesoGlobal.value
    ? uzdis.value.map(u => u.nombre)
    : uzdis.value.filter(u => u.id === uzdiUsuarioId.value).map(u => u.nombre)
)

const rangoInvalido = computed(() =>
  !!form.fechaDesde && !!form.fechaHasta && form.fechaHasta < form.fechaDesde
)

const formValido = computed(() =>
  !!form.tipo && !!form.zona && !!form.fechaDesde && !!form.fechaHasta && !rangoInvalido.value
)

async function cargarDatosOpcionales() {
  const tipos = tiposDisponibles.value
  if (tipos.includes('Familias y representantes')) {
    try {
      const { data } = await api.get<RepresentanteRow[]>(ENDPOINTS.representante)
      representantes.value = listaDe<RepresentanteRow>(data).filter(r => r.activo !== false)
    } catch {
      errorCarga.value = 'No se pudieron cargar los representantes para el reporte de familias.'
    }
  }
  if (tipos.includes('Participación en talleres')) {
    try {
      const [t, a] = await Promise.all([
        api.get<TallerRow[]>(ENDPOINTS.taller),
        api.get<AsistenciaRow[]>(ENDPOINTS.asistenciaTaller),
      ])
      talleres.value = listaDe<TallerRow>(t.data).filter(x => x.activo !== false)
      asistencias.value = listaDe<AsistenciaRow>(a.data).filter(x => x.estado !== false)
    } catch {
      errorCarga.value = 'No se pudieron cargar los talleres y asistencias para el reporte de participación.'
    }
  }
  if (tipos.some(t => ['Medidas socioeducativas', 'Expedientes', 'Revisiones y seguimiento', 'Estadístico general'].includes(t))) {
    try {
      const { data } = await api.get<MedidaExpedienteRow[]>(ENDPOINTS.medidaExpediente)
      medidasExpediente.value = listaDe<MedidaExpedienteRow>(data).filter(x => x.estado !== false)
    } catch {
      errorCarga.value = 'No se pudieron cargar las medidas de los expedientes para completar los indicadores.'
    }
  }
}

onMounted(async () => {
  await cargarCatalogos()
  form.tipo = tiposDisponibles.value[0] ?? ''
  form.zona = esAccesoGlobal.value ? 'Todas las zonas' : zonaUsuario.value
  try {
    const [resultadoAdolescentes, resultadoExpedientes] = await Promise.allSettled([
      adolescenteService.getAll(),
      expedienteService.getAll(),
    ])
    if (resultadoAdolescentes.status === 'fulfilled') adolescentes.value = resultadoAdolescentes.value
    if (resultadoExpedientes.status === 'fulfilled') expedientes.value = resultadoExpedientes.value
    if (resultadoAdolescentes.status === 'rejected' && resultadoExpedientes.status === 'rejected') {
      errorCarga.value = 'El backend no autorizó los datos base para la vista previa. Puede usar las descargas institucionales según su perfil.'
    }
    await cargarDatosOpcionales()
  } finally {
    loadingData.value = false
  }
})

function resetForm() {
  Object.assign(form, {
    ...defaultForm,
    tipo: tiposDisponibles.value[0] ?? '',
    zona: esAccesoGlobal.value ? 'Todas las zonas' : zonaUsuario.value,
    fechaDesde: inicioAnio(),
    fechaHasta: hoyISO(),
  })
  generated.value = false
  errorCarga.value = ''
}

function generar() {
  if (!formValido.value) {
    toast.error(rangoInvalido.value
      ? 'La fecha hasta no puede ser anterior a la fecha desde.'
      : 'Complete el tipo de reporte, la UZDI y el rango de fechas.')
    return
  }
  generated.value = true
}

const zonaId = computed(() =>
  form.zona && form.zona !== 'Todas las zonas'
    ? uzdis.value.find(u => u.nombre === form.zona)?.id ?? null
    : null
)

function coincideZona(uzdiId?: number | null): boolean {
  return !zonaId.value || uzdiId === zonaId.value
}

// Adolescente no posee uzdi_id en el DTO DDL v8. Su sede de seguimiento
// se obtiene de los expedientes que lo vinculan a una UZDI. Nunca se asume
// que un adolescente sin expediente pertenezca a una sede específica.
function coincideZonaAdolescente(adolescente: AdolRow): boolean {
  if (!zonaId.value) return true
  if (typeof adolescente._raw.uzdi_id === 'number') {
    return adolescente._raw.uzdi_id === zonaId.value
  }
  return expedientes.value.some((expediente) =>
    expediente._raw.adlc_id === adolescente.id && expediente._raw.uzdi_id === zonaId.value,
  )
}

function enRango(iso?: string | null): boolean {
  if (!iso) return false
  const fecha = iso.substring(0, 10)
  return fecha >= form.fechaDesde && fecha <= form.fechaHasta
}

const adolescentesFiltrados = computed(() =>
  adolescentes.value.filter(a => coincideZonaAdolescente(a) && enRango(a._raw.fecha_ingr))
)
const expedientesFiltrados = computed(() =>
  expedientes.value.filter(e => coincideZona(e._raw.uzdi_id))
)

// Fuente única de la tabla de detalle, de la impresión y del Excel.
// Utiliza GET /expediente y GET /medida-expediente, que ya muestran registros.
const filasExpedientes = computed<FilaInforme[]>(() =>
  expedientesFiltrados.value.map((expediente) => {
    const medidas = medidasExpediente.value.filter(m => m.expe_id === expediente.id)
    return {
      numeroCausa: expediente.causa !== '—' ? expediente.causa : expediente.codigo,
      estado: expediente.estado,
      uzdi: expediente.uzdi,
      infraccion: expediente.infraccion,
      medidas: medidas.map(m => m.medida?.nombre || 'Medida sin nombre').join('; ') || 'Sin medidas',
      cumplimiento: medidas.map(m => m.estado_cumplimiento || 'Sin estado').join('; ') || 'Sin medidas',
    }
  }),
)
const representantesFiltrados = computed(() =>
  representantes.value.filter(r => coincideZona(r.uzdi_id) && enRango(r.creado_en))
)
const talleresFiltrados = computed(() =>
  talleres.value.filter(t => coincideZona(t.uzdi_id) && enRango(t.fecha))
)

async function registrarDescarga(formato: 'CSV' | 'PDF') {
  // Ruta heredada del mock: el backend real registra la descarga internamente.
  if (import.meta.env.VITE_USE_MOCK !== 'true') return
  try {
    await api.post('/reporte/descarga', {
      tipo: form.tipo || 'Estadístico general',
      formato,
      desde: form.fechaDesde || undefined,
      hasta: form.fechaHasta || undefined,
    })
  } catch {
    toast.error('El reporte se generó, pero no se pudo registrar la descarga en la bitácora.')
  }
}

async function descargarPDF() {
  await registrarDescarga('PDF')
  window.print()
}

function exportarExcel(): void {
  if (!generated.value || !formValido.value || loadingData.value) return
  descargarInformeXlsx({
    titulo: form.tipo,
    zona: form.zona,
    periodo: form.periodo,
    desde: form.fechaDesde,
    hasta: form.fechaHasta,
    indicadores: reporteData.value.filas.map((f) => ({
      indicador: f.indicador,
      valor: f.valor,
    })),
    expedientes: filasExpedientes.value,
  })
  toast.success('Informe Excel (.xlsx) descargado con los datos de la API UZDI.')
}

async function exportarCSV() {
  const escapar = (valor: string | number) => {
    const texto = String(valor)
    // Evitar interpretación de fórmulas al abrir en una hoja de cálculo.
    const seguro = /^[=+\-@]/.test(texto) ? "'" + texto : texto
    return '"' + seguro.replace(/"/g, '""') + '"'
  }
  const filas = [['Indicador', 'Valor'], ...reporteData.value.filas.map((f) =>
    [f.indicador, String(f.valor)],
  )]
  // Excel en configuración regional española suele usar punto y coma.
  const contenido = 'sep=;\r\n' + filas
    .map((fila) => fila.map((valor) => escapar(valor)).join(';'))
    .join('\r\n')
  const blob = new Blob(['\ufeff' + contenido], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const enlace = document.createElement('a')
  const tipo = (form.tipo || 'estadistico-general').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  enlace.href = url
  enlace.download = 'reporte-' + tipo + '-' + new Date().toISOString().slice(0, 10) + '.csv'
  document.body.appendChild(enlace)
  enlace.click()
  enlace.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  await registrarDescarga('CSV')
  toast.success('CSV exportado con columnas Indicador y Valor.')
}

function diasHasta(isoDate: string) {
  const diff = new Date(isoDate).getTime() - Date.now()
  return Math.ceil(diff / (1000 * 60 * 60 * 24))
}

const reporteData = computed(() => {
  const adols = adolescentesFiltrados.value
  const expes = expedientesFiltrados.value
  const enProceso = expes.filter(e => e.estado === 'En proceso').length
  const conAlerta = expes.filter(e => e.estado === 'Atraso' || e.estado === 'Incomparecencia').length
  const atrasos   = expes.filter(e => e.estado === 'Atraso').length
  const incompar  = expes.filter(e => e.estado === 'Incomparecencia').length
  const expedientesIds = new Set(expes.map(e => e.id))
  const medidas = medidasExpediente.value.filter(m => expedientesIds.has(m.expe_id) && enRango(m.fecha_inicio))
  const conFin = medidas.filter(m => !!m.fecha_fin)
  const tipo = form.tipo || tiposDisponibles.value[0] || 'Estadístico general'

  if (tipo === 'Estadístico general') {
    return {
      stats: [
        { color: 'blue',  num: String(adols.length),  label: 'Adolescentes registrados' },
        { color: 'green', num: String(enProceso),     label: 'Expedientes en proceso'   },
        { color: 'amber', num: String(conAlerta),     label: 'Con alerta'               },
        { color: 'slate', num: String(expes.length),  label: 'Total expedientes'        },
      ],
      filas: [
        { indicador: 'Adolescentes registrados',      valor: adols.length         },
        { indicador: 'Total expedientes',             valor: expes.length         },
        { indicador: 'En proceso',                    valor: enProceso            },
        { indicador: 'Con alerta (Atraso / Incomparecencia)', valor: conAlerta   },
        { indicador: 'Con fecha de vencimiento',      valor: conFin.length        },
      ],
    }
  }

  if (tipo === 'Adolescentes activos') {
    const reincidentes = adols.filter(a => a._raw.reincide === true).length
    const edad14_15    = adols.filter(a => a.edad >= 14 && a.edad <= 15).length
    const edad16_17    = adols.filter(a => a.edad >= 16 && a.edad <= 17).length
    return {
      stats: [
        { color: 'blue',  num: String(adols.length),  label: 'Total registrados'  },
        { color: 'amber', num: String(reincidentes),  label: 'Reincidentes'       },
        { color: 'green', num: String(edad14_15),     label: 'Edades 14–15 años'  },
        { color: 'slate', num: String(edad16_17),     label: 'Edades 16–17 años'  },
      ],
      filas: [
        { indicador: 'Total adolescentes',   valor: adols.length                      },
        { indicador: 'Reincidentes',         valor: reincidentes                      },
        { indicador: 'Rango 14–15 años',     valor: edad14_15                         },
        { indicador: 'Rango 16–17 años',     valor: edad16_17                         },
        { indicador: 'Otras edades',         valor: adols.length - edad14_15 - edad16_17 },
      ],
    }
  }

  if (tipo === 'Medidas socioeducativas') {
    const counts: Record<string, number> = {}
    for (const asignacion of medidas) {
      const nombre = asignacion.medida?.nombre || 'Medida sin nombre'
      counts[nombre] = (counts[nombre] ?? 0) + 1
    }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6)
    return {
      stats: [
        { color: 'green', num: String(expes.length), label: 'Total expedientes'  },
        { color: 'blue',  num: String(enProceso),    label: 'En proceso'         },
        { color: 'amber', num: String(atrasos),      label: 'En atraso'          },
        { color: 'red',   num: String(incompar),     label: 'Incomparecencia'    },
      ],
      filas: top.map(([indicador, valor]) => ({ indicador, valor })),
    }
  }

  if (tipo === 'Expedientes') {
    const vencen7  = conFin.filter(m => { const d = diasHasta(m.fecha_fin!); return d >= 0 && d <= 7 }).length
    const vencen30 = conFin.filter(m => { const d = diasHasta(m.fecha_fin!); return d >= 0 && d <= 30 }).length
    const vencidos = conFin.filter(m => diasHasta(m.fecha_fin!) < 0).length
    return {
      stats: [
        { color: 'green', num: String(expes.length), label: 'Total expedientes'   },
        { color: 'blue',  num: String(enProceso),    label: 'En proceso'          },
        { color: 'amber', num: String(vencen7),      label: 'Vencen en 7 días'    },
        { color: 'red',   num: String(vencidos),     label: 'Vencidos'            },
      ],
      filas: [
        { indicador: 'Total expedientes',           valor: expes.length  },
        { indicador: 'En proceso',                  valor: enProceso     },
        { indicador: 'Con alerta',                  valor: conAlerta     },
        { indicador: 'Vencen próximos 7 días',      valor: vencen7       },
        { indicador: 'Vencen próximos 30 días',     valor: vencen30      },
        { indicador: 'Ya vencidos',                 valor: vencidos      },
      ],
    }
  }

  if (tipo === 'Expedientes por UZDI') {
    const counts: Record<string, number> = {}
    for (const e of expes) counts[e.uzdi] = (counts[e.uzdi] ?? 0) + 1
    const filas = Object.entries(counts).sort((a, b) => b[1] - a[1])
      .map(([indicador, valor]) => ({ indicador, valor }))
    return {
      stats: [
        { color: 'blue',  num: String(filas.length), label: 'UZDI con expedientes' },
        { color: 'green', num: String(expes.length), label: 'Total expedientes'    },
        { color: 'amber', num: String(conAlerta),    label: 'Con alerta'           },
        { color: 'slate', num: String(enProceso),    label: 'En proceso'           },
      ],
      filas: filas.length ? filas : [{ indicador: 'Sin expedientes en el rango', valor: 0 }],
    }
  }

  if (tipo === 'Infracciones') {
    const agrupado = new Map<string, { expedientes: number; adolescentes: Set<number> }>()
    for (const expediente of expes) {
      const infraccion = expediente.infraccion || 'Sin infracción registrada'
      const actual = agrupado.get(infraccion) ?? { expedientes: 0, adolescentes: new Set<number>() }
      actual.expedientes++
      const adolescenteId = Number(expediente._raw.adlc_id)
      if (Number.isInteger(adolescenteId) && adolescenteId > 0) actual.adolescentes.add(adolescenteId)
      agrupado.set(infraccion, actual)
    }
    const filas = [...agrupado.entries()].sort(([, a], [, b]) => b.expedientes - a.expedientes)
      .flatMap(([infraccion, valores]) => [
        { indicador: `${infraccion} — expedientes`, valor: valores.expedientes },
        { indicador: `${infraccion} — adolescentes únicos`, valor: valores.adolescentes.size },
        { indicador: `${infraccion} — porcentaje de expedientes`, valor: expes.length ? `${((valores.expedientes / expes.length) * 100).toFixed(1)}%` : '0.0%' },
      ])
    return {
      stats: [
        { color: 'blue', num: String(expes.length), label: 'Expedientes analizados' },
        { color: 'green', num: String(new Set(expes.map(e => e._raw.adlc_id).filter(Boolean)).size), label: 'Adolescentes únicos' },
        { color: 'amber', num: String(agrupado.size), label: 'Infracciones distintas' },
        { color: 'slate', num: String(conAlerta), label: 'Expedientes con alerta' },
      ],
      filas: filas.length ? filas : [{ indicador: 'Sin expedientes para los filtros aplicados', valor: 0 }],
    }
  }

  if (tipo === 'Familias y representantes') {
    const reps = representantesFiltrados.value
    const counts: Record<string, number> = {}
    for (const r of reps) {
      const p = r.parentesco || 'Sin parentesco registrado'
      counts[p] = (counts[p] ?? 0) + 1
    }
    const filas = Object.entries(counts).sort((a, b) => b[1] - a[1])
      .map(([indicador, valor]) => ({ indicador, valor }))
    return {
      stats: [
        { color: 'blue',  num: String(reps.length), label: 'Representantes registrados' },
        { color: 'green', num: String(filas.length), label: 'Parentescos distintos'     },
        { color: 'amber', num: String(adols.length), label: 'Adolescentes en el rango'  },
        { color: 'slate', num: String(expes.length), label: 'Expedientes en el rango'   },
      ],
      filas: filas.length ? filas : [{ indicador: 'Sin representantes en el rango', valor: 0 }],
    }
  }

  if (tipo === 'Participación en talleres') {
    const tallerIds = new Set(talleresFiltrados.value.map(t => t.id))
    const asis = asistencias.value.filter(a => tallerIds.has(a.tall_id) && coincideZona(a.uzdi_id))
    const adolSi = asis.filter(a => a.tipo_asistente === 'adolescente' && a.asistio).length
    const repSi = asis.filter(a => a.tipo_asistente === 'representante' && a.asistio).length
    const filas = talleresFiltrados.value.map(t => {
      const propias = asis.filter(a => a.tall_id === t.id)
      return {
        indicador: `${t.nombre} (${t.fecha})`,
        valor: propias.filter(a => a.tipo_asistente === 'adolescente' && a.asistio).length,
      }
    })
    return {
      stats: [
        { color: 'blue',  num: String(talleresFiltrados.value.length), label: 'Talleres en el rango'     },
        { color: 'green', num: String(adolSi), label: 'Asistencias de adolescentes' },
        { color: 'amber', num: String(repSi),  label: 'Asistencias de representantes' },
        { color: 'slate', num: String(asis.length), label: 'Registros de asistencia' },
      ],
      filas: filas.length ? filas : [{ indicador: 'Sin talleres en el rango', valor: 0 }],
    }
  }

  const vencen7  = conFin.filter(m => { const d = diasHasta(m.fecha_fin!); return d >= 0 && d <= 7 }).length
  const vencen30 = conFin.filter(m => { const d = diasHasta(m.fecha_fin!); return d >= 0 && d <= 30 }).length
  const vencidos = conFin.filter(m => diasHasta(m.fecha_fin!) < 0).length
  return {
    stats: [
      { color: 'amber', num: String(vencen7),       label: 'Vencen en 7 días'      },
      { color: 'red',   num: String(vencidos),      label: 'Ya vencidos'            },
      { color: 'green', num: String(enProceso),     label: 'En proceso activo'      },
      { color: 'blue',  num: String(conFin.length), label: 'Con fecha de venc.'     },
    ],
    filas: [
      { indicador: 'Con fecha de vencimiento',             valor: conFin.length             },
      { indicador: 'Vencen próximos 7 días',               valor: vencen7                   },
      { indicador: 'Vencen próximos 30 días',              valor: vencen30                  },
      { indicador: 'Ya vencidos',                          valor: vencidos                  },
      { indicador: 'Sin fecha de vencimiento registrada',  valor: expes.length - conFin.length },
    ],
  }
})

const fechaRangoLabel = computed(() => {
  if (form.fechaDesde && form.fechaHasta) return `${form.fechaDesde} – ${form.fechaHasta}`
  return 'Sin rango seleccionado'
})
</script>

<template>
  <!-- Hero -->
  <div class="hero">
    <p class="hero-eyebrow">Análisis</p>
    <div class="hero-row">
      <div>
        <h1>Reportes</h1>
        <p>Generación de informes estadísticos y operativos de la UZDI</p>
      </div>
    </div>
  </div>

  <!-- Filtros -->
  <div class="card" style="margin-bottom:16px;">
    <div class="card-head">
      <h3>Configuración del reporte</h3>
      <p style="font-size:13px;color:var(--color-text-secondary);margin:0;">
        Informes generados con datos reales de la API. El reporte incluye indicadores y detalle de expedientes autorizados.
      </p>
    </div>
    <div class="card-body">
      <div class="frow c3" style="margin-bottom:16px;">
        <div class="f">
          <label class="f-label" for="rep-tipo">Tipo de reporte <span class="req">*</span></label>
          <select id="rep-tipo" class="f-ctl" v-model="form.tipo">
            <option value="" disabled>Seleccione el tipo…</option>
            <option v-for="t in tiposDisponibles" :key="t" :value="t">{{ t }}</option>
          </select>
          <div v-if="tiposDisponibles.length === 0" class="f-err" role="alert">
            Su perfil no tiene tipos de reporte asignados.
          </div>
        </div>
        <div class="f">
          <label class="f-label" for="rep-periodo">Período</label>
          <select id="rep-periodo" class="f-ctl" v-model="form.periodo">
            <option>Mensual</option>
            <option>Trimestral</option>
            <option>Semestral</option>
            <option>Anual</option>
          </select>
        </div>
        <div class="f">
          <label class="f-label" for="rep-zona">Zona / UZDI <span class="req">*</span></label>
          <select id="rep-zona" class="f-ctl" v-model="form.zona" :disabled="!esAccesoGlobal">
            <option v-if="esAccesoGlobal" value="Todas las zonas">Todas las zonas</option>
            <option v-for="z in uzdiOptions" :key="z" :value="z">{{ z }}</option>
          </select>
          <div v-if="!esAccesoGlobal" class="f-help">
            {{ zonaUsuario ? 'Fijada a su UZDI por alcance de datos.' : 'Su cuenta no tiene una UZDI asignada. Consulte con el administrador.' }}
          </div>
        </div>
      </div>
      <div class="frow c2">
        <div class="f">
          <label class="f-label" for="rep-desde">Fecha desde <span class="req">*</span></label>
          <input id="rep-desde" class="f-ctl" type="date" v-model="form.fechaDesde" />
          <div class="f-help">Para incluir ingresos de 2025, seleccione una fecha desde ese año.</div>
        </div>
        <div class="f">
          <label class="f-label" for="rep-hasta">Fecha hasta <span class="req">*</span></label>
          <input id="rep-hasta" class="f-ctl" type="date" v-model="form.fechaHasta" />
          <div v-if="rangoInvalido" class="f-err" role="alert">La fecha hasta no puede ser anterior a la fecha desde.</div>
        </div>
      </div>
      <div v-if="errorCarga" class="f-err" role="alert" style="margin-top:12px;">{{ errorCarga }}</div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;padding-top:18px;border-top:1px solid var(--color-border);">
        <button class="btn btn-ghost" type="button" @click="resetForm">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
          Limpiar
        </button>
        <button class="btn btn-primary" type="button" :disabled="loadingData || !formValido" @click="generar">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16V9"/><path d="M12 16V5"/><path d="M17 16v-7"/></svg>
          {{ loadingData ? 'Cargando datos…' : 'Generar reporte' }}
        </button>
      </div>
    </div>
  </div>

  <!-- Empty state -->
  <div v-if="!generated" class="card">
    <div class="card-body">
      <div class="empty">
        <div class="empty-ico">
          <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16V9"/><path d="M12 16V5"/><path d="M17 16v-7"/></svg>
        </div>
        <h3>Configure los parámetros para generar el reporte</h3>
        <p>Seleccione el tipo de reporte y haga clic en <b>Generar reporte</b>.</p>
      </div>
    </div>
  </div>

  <!-- Reporte con datos reales -->
  <div v-else class="card">
    <div class="card-head" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
      <div>
        <h3>{{ form.tipo || 'Estadístico general' }}</h3>
        <p style="font-size:13px;color:var(--color-text-secondary);margin:0;">
          {{ form.zona || 'Todas las zonas' }} · {{ form.periodo }} · {{ fechaRangoLabel }}
        </p>
      </div>
      <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-sm" type="button" title="Descarga CSV compatible con Excel" :disabled="!formValido" @click="exportarCSV">Exportar CSV (Excel)</button>
        <button class="btn btn-sm btn-primary" type="button" :disabled="!formValido" @click="descargarPDF">Imprimir informe / Guardar PDF</button>
        <button class="btn btn-sm" type="button" title="Informe Excel real (.xlsx) generado con los expedientes e indicadores visibles" :disabled="!formValido" @click="exportarExcel">Descargar Excel (.xlsx)</button>
      </div>
    </div>
    <div class="card-body">
      <!-- Stats reales -->
      <div class="stat-grid" style="margin-bottom:20px;">
        <div v-for="s in reporteData.stats" :key="s.label" class="stat">
          <div class="stat-top">
            <div :class="['stat-ico', s.color]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16V9"/><path d="M12 16V5"/><path d="M17 16v-7"/></svg>
            </div>
          </div>
          <div class="stat-num">{{ s.num }}</div>
          <div class="stat-label">{{ s.label }}</div>
        </div>
      </div>

      <!-- Tabla de indicadores reales -->
      <div v-if="reporteData.filas.length" class="tbl-card">
        <table class="tbl">
          <thead>
            <tr>
              <th>Indicador</th>
              <th style="text-align:right;">Cantidad</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in reporteData.filas" :key="f.indicador">
              <td>{{ f.indicador }}</td>
              <td style="text-align:right;font-weight:600;">{{ f.valor }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty" style="padding:24px;">
        <p>Sin datos para mostrar. Ajuste el rango de fechas o registre información primero.</p>
      </div>
      <div v-if="filasExpedientes.length" class="detalle-reporte">
        <h3>Detalle de expedientes de la UZDI seleccionada</h3>
        <p class="f-help">Datos obtenidos del backend con la sesión autorizada. No incluye documentos de identidad.</p>
        <div class="tbl-card">
          <table class="tbl">
            <thead>
              <tr><th>N.º causa</th><th>Estado</th><th>UZDI</th><th>Infracción</th><th>Medida socioeducativa</th><th>Cumplimiento</th></tr>
            </thead>
            <tbody>
              <tr v-for="exp in filasExpedientes" :key="exp.numeroCausa">
                <td>{{ exp.numeroCausa }}</td>
                <td>{{ exp.estado }}</td>
                <td>{{ exp.uzdi }}</td>
                <td>{{ exp.infraccion }}</td>
                <td>{{ exp.medidas }}</td>
                <td>{{ exp.cumplimiento }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p class="f-help" style="margin-top:16px;">
        El rango temporal filtra las fechas de ingreso de adolescentes y de inicio de medidas;
        los expedientes se agrupan por sede UZDI. La fuente es la API institucional autenticada.
      </p>
    </div>
  </div>

  <!-- Hoja exclusiva de impresión: no imprime formularios, navegación ni botones. -->
  <Teleport to="body">
    <section v-if="generated" id="uzdi-informe-impresion" class="uzdi-informe-impresion">
      <div class="informe-cabecera">
        <div class="informe-entidad">Sistema Informático para las UZDI · SNAI</div>
        <h1>{{ form.tipo }}</h1>
        <p>Informe de análisis estadístico y seguimiento institucional</p>
      </div>
      <div class="informe-metadatos">
        <div><b>Zona / UZDI:</b> {{ form.zona }}</div>
        <div><b>Período:</b> {{ form.periodo }}</div>
        <div><b>Desde:</b> {{ form.fechaDesde }}</div>
        <div><b>Hasta:</b> {{ form.fechaHasta }}</div>
        <div><b>Fecha de emisión:</b> {{ new Date().toLocaleString('es-EC') }}</div>
        <div><b>Origen:</b> API del Sistema Informático para las UZDI</div>
      </div>
      <h2>1. Resumen de indicadores</h2>
      <table class="informe-tabla">
        <thead><tr><th>Indicador</th><th class="num">Cantidad</th></tr></thead>
        <tbody>
          <tr v-for="fila in reporteData.filas" :key="fila.indicador">
            <td>{{ fila.indicador }}</td><td class="num">{{ fila.valor }}</td>
          </tr>
        </tbody>
      </table>
      <template v-if="filasExpedientes.length">
        <h2>2. Detalle de expedientes</h2>
        <table class="informe-tabla">
          <thead>
            <tr>
              <th>N.º causa</th><th>Estado</th><th>UZDI</th><th>Infracción</th>
              <th>Medida socioeducativa</th><th>Cumplimiento</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="exp in filasExpedientes" :key="exp.numeroCausa">
              <td>{{ exp.numeroCausa }}</td><td>{{ exp.estado }}</td><td>{{ exp.uzdi }}</td>
              <td>{{ exp.infraccion }}</td><td>{{ exp.medidas }}</td><td>{{ exp.cumplimiento }}</td>
            </tr>
          </tbody>
        </table>
      </template>
      <p class="informe-metodologia">
        <b>Nota metodológica:</b> Los indicadores se calculan a partir de las consultas
        autenticadas de la API. El rango temporal afecta a los ingresos y al inicio de medidas;
        los expedientes se seleccionan por sede UZDI. No se incluyen datos simulados por el navegador.
      </p>
      <footer class="informe-pie">Sistema Informático para las UZDI · Informe generado por el sistema · {{ new Date().toLocaleDateString('es-EC') }}</footer>
    </section>
  </Teleport>
</template>

<style>
.detalle-reporte { margin-top: 24px; }
.detalle-reporte h3 { margin: 0 0 6px; font-weight: 700; font-size: 16px; }
.detalle-reporte .tbl-card { margin-top: 12px; }
.detalle-reporte .tbl { min-width: 900px; }
.detalle-reporte .tbl td { font-size: 12px; vertical-align: top; }
@media screen {
  #uzdi-informe-impresion { display: none !important; }
}
@media print {
  @page { size: A4 landscape; margin: 13mm; }
  html, body { background: white !important; margin: 0 !important; padding: 0 !important; }
  #app { display: none !important; }
  body > #uzdi-informe-impresion {
    display: block !important;
    position: static !important;
    width: auto !important;
    color: #17213b !important;
    background: white !important;
    font-family: Arial, Helvetica, sans-serif !important;
    font-size: 10pt !important;
  }
  #uzdi-informe-impresion * { box-sizing: border-box; }
  #uzdi-informe-impresion .informe-cabecera {
    color: #fff !important;
    background: #243c79 !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    padding: 15px 20px;
    margin-bottom: 18px;
  }
  #uzdi-informe-impresion .informe-entidad { font-size: 10pt; font-weight: 700; letter-spacing: .03em; }
  #uzdi-informe-impresion h1 { font-size: 19pt; margin: 6px 0 4px; color: #fff !important; }
  #uzdi-informe-impresion .informe-cabecera p { font-size: 9pt; margin: 0; }
  #uzdi-informe-impresion .informe-metadatos {
    display: grid; grid-template-columns: repeat(3, 1fr);
    border: 1px solid #d1d9e6; padding: 12px; gap: 7px 12px; margin-bottom: 20px;
  }
  #uzdi-informe-impresion h2 {
    font-size: 12.5pt; color: #243c79 !important; margin: 18px 0 9px;
    break-after: avoid;
  }
  #uzdi-informe-impresion .informe-tabla {
    border-collapse: collapse; width: 100%; font-size: 9pt; table-layout: auto;
  }
  #uzdi-informe-impresion .informe-tabla th {
    color: #fff !important; background: #2b4170 !important;
    border: 1px solid #2b4170; text-align: left; padding: 8px;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  #uzdi-informe-impresion .informe-tabla td {
    border: 1px solid #d1d9e6; padding: 7px 8px; vertical-align: top;
    overflow-wrap: anywhere;
  }
  #uzdi-informe-impresion .informe-tabla tr { break-inside: avoid; }
  #uzdi-informe-impresion .informe-tabla thead { display: table-header-group; }
  #uzdi-informe-impresion .informe-tabla .num { text-align: right; width: 16%; }
  #uzdi-informe-impresion .informe-metodologia {
    margin-top: 20px; font-size: 8.5pt; color: #4b5563;
    border-top: 1px solid #d1d9e6; padding-top: 10px;
  }
  #uzdi-informe-impresion .informe-pie { color: #64748b; font-size: 8pt; margin-top: 14px; text-align: center; }
}
</style>
