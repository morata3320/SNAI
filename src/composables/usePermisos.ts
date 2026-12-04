import { computed, ref } from 'vue'
import api from '../services/api'
import { USE_MOCK, moduloDisponibleEnBackend } from '../services/backend-contract'
import { useAuth } from './useAuth'
import {
  ROL_USUARIO,
  can,
  canAccess,
  defaultPermissions,
  type Action,
  type ModuleId,
  type RolePermissions,
} from '../router/access'

const LS_PERMISOS = 'uzdi_permisos'

interface Snapshot {
  rol: number
  permisos: RolePermissions
}

function leerSnapshot(): Snapshot | null {
  try {
    const raw = localStorage.getItem(LS_PERMISOS)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Snapshot>
    if (typeof parsed.rol !== 'number' || !parsed.permisos || typeof parsed.permisos !== 'object') {
      return null
    }
    return { rol: parsed.rol, permisos: parsed.permisos as RolePermissions }
  } catch {
    return null
  }
}

function guardarSnapshot(snapshot: Snapshot): void {
  localStorage.setItem(LS_PERMISOS, JSON.stringify(snapshot))
}

const snapshot = ref<Snapshot | null>(leerSnapshot())
const cargando = ref(false)
const error = ref<string | null>(null)
const ACCIONES_VALIDAS = new Set<Action>(['view', 'create', 'edit', 'deactivate'])


// Acciones efectivas de seguridad.prms devueltas por GET /auth/me.
// En modo real no se derivan privilegios del tipo de persona ni de localStorage.
const RECURSOS_MODULO: Partial<Record<ModuleId, string[]>> = {
  usuarios: ['users'],
  uzdi: ['uzdi'],
  perfiles: ['perfil'],
  permisos: ['permiso'],
  adolescentes: ['adolescente'],
  representantes: ['representante'],
  'contexto-familiar': ['adolescente-representante'],
  talleres: ['taller'],
  'asistencia-talleres': ['asistencia-taller'],
  expedientes: ['expediente'],
  medidas: ['medida-expediente', 'medida-socioeducativa'],
  documentos: ['documento-expediente'],
  gdos: ['gdo'],
  catalogos: ['nacionalidad', 'estado-civil', 'etnia', 'gdo', 'provincia', 'canton',
    'infraccion', 'medida-socioeducativa', 'uzdi'],
  reportes: ['reportes'],
  bitacora: ['historial'],
}

function permisosDelBackend(value: unknown): RolePermissions | null {
  if (!Array.isArray(value)) return null
  const efectivos = new Set(value.filter((accion): accion is string =>
    typeof accion === 'string',
  ))
  const resultado: RolePermissions = {
    dashboard: ['view'],
    perfil: ['view', 'edit'],
  }
  for (const [modulo, recursos] of Object.entries(RECURSOS_MODULO) as [ModuleId, string[]][]) {
    const permitidas = new Set<Action>()
    const operacion = [
      ['consultar', 'view'], ['crear', 'create'],
      ['actualizar', 'edit'], ['eliminar', 'deactivate'],
    ] as const
    for (const [backend, interfaz] of operacion) {
      // Catálogos reúne múltiples tablas maestras. Nunca mostrar su escritura
      // salvo que el perfil tenga la acción sobre todas las tablas del grupo.
      const autorizado = modulo === 'catalogos' && interfaz !== 'view'
        ? recursos.every((recurso) => efectivos.has(recurso + '.' + backend))
        : recursos.some((recurso) => efectivos.has(recurso + '.' + backend))
      if (autorizado) permitidas.add(interfaz)
    }
    if (permitidas.size) resultado[modulo] = [...permitidas]
  }
  return resultado
}

function permisosDeSesion(value: unknown): RolePermissions | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const resultado: RolePermissions = {}
  let reconocidos = 0
  for (const [module, actions] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(actions)) continue
    const validas = actions.filter((action): action is Action =>
      typeof action === 'string' && ACCIONES_VALIDAS.has(action as Action),
    )
    if (validas.length) {
      resultado[module as ModuleId] = validas
      reconocidos++
    }
  }
  return reconocidos ? resultado : null
}

/** Permisos vigentes para el guard: snapshot de la sesión o matriz por defecto. */
export function permisosVigentes(tppr: number | undefined | null): RolePermissions {
  const actual = tppr ?? ROL_USUARIO
  const snap = snapshot.value
  if (snap && snap.rol === actual) return snap.permisos
  return defaultPermissions(actual)
}

/**
 * Permisos del usuario en sesión. Los cambios hechos en RF-10 se aplican
 * en el siguiente ingreso (se cargan al iniciar sesión y quedan en el snapshot).
 */
export function usePermisos() {
  const { user } = useAuth()

  // En producción el rol de interfaz procede del perfil activo de /auth/me.
  // Solo el mock conserva la antigua correspondencia por `tppr_id`.
  const tppr = computed(() => {
    const activo = Number(user.value?.['ui_role_id'])
    if (Number.isInteger(activo) && activo > 0) return activo
    return USE_MOCK ? (user.value?.['tppr_id'] as number ?? ROL_USUARIO) : ROL_USUARIO
  })
  const permisos = computed<RolePermissions>(() => {
    if (!USE_MOCK) return permisosDelBackend(user.value?.['acciones_backend']) ?? {
      dashboard: ['view'], perfil: ['view', 'edit'],
    }
    return permisosVigentes(tppr.value)
  })

  function puede(module: ModuleId, action: Action): boolean {
    return can(module, action, tppr.value, permisos.value)
  }

  function visible(module: ModuleId): boolean {
    return moduloDisponibleEnBackend(module) && canAccess(module, tppr.value, permisos.value)
  }

  /** Carga la matriz vigente del rol desde /permisos/:rol y la fija para esta sesión. */
  async function cargar(): Promise<void> {
    cargando.value = true
    error.value = null
    const rol = tppr.value
    try {
      // Render publica /permiso (registros individuales), no la matriz
      // /permisos/:rol del simulador. Hasta que el DTO documente su forma,
      // se usa la matriz local sin inventar una conversión.
      if (!USE_MOCK) {
        // El backend es la fuente autoritativa y el snapshot histórico no es
        // confiable para permisos o cambio de cuenta.
        snapshot.value = null
        localStorage.removeItem(LS_PERMISOS)
        if (!Array.isArray(user.value?.['acciones_backend'])) {
          error.value = 'La API no devolvió acciones de autorización para esta sesión.'
        }
        return
      }
      const { data } = await api.get<RolePermissions>(`/permisos/${rol}`)
      snapshot.value = { rol, permisos: data }
      guardarSnapshot(snapshot.value)
    } catch {
      const porDefecto = defaultPermissions(rol)
      snapshot.value = { rol, permisos: porDefecto }
      guardarSnapshot(snapshot.value)
      error.value = 'No se pudo cargar la matriz de permisos; se usó la configuración por defecto.'
    } finally {
      cargando.value = false
    }
  }

  function limpiar(): void {
    snapshot.value = null
    localStorage.removeItem(LS_PERMISOS)
  }

  return {
    tppr,
    permisos,
    cargando,
    error,
    puede,
    visible,
    can: puede,
    canAccess: visible,
    moduleVisible: visible,
    cargar,
    limpiar,
  }
}
