import { computed } from 'vue'
import { useAuth } from './useAuth'
import { useCatalogos } from './useCatalogos'
import { USE_MOCK } from '../services/backend-contract'

interface ConUzdi {
  uzdi_id?: number | null
}

/**
 * Alcance por UZDI (RF-02, RF-03, RF-11, RNF-05):
 * La interfaz respeta el ámbito declarado por /auth/me; el backend debe
 * volver a comprobar sede y acción en cada petición.
 */
export function useAlcance() {
  const { user } = useAuth()
  const { uzdis } = useCatalogos()

  const alcance = computed(() => String(user.value?.['alcance'] ?? ''))
  const uiRole = computed(() => Number(user.value?.['ui_role_id'] ?? 5))
  const uzdiId = computed<number | null>(() => {
    const id = user.value?.['uzdi_id']
    return typeof id === 'number' ? id : null
  })
  const esGlobal = computed(() => USE_MOCK ? (uiRole.value === 3 || uiRole.value === 4) : alcance.value === 'nacional')
  const uzdiActual = computed(() => uzdis.value.find((u) => u.id === uzdiId.value) ?? null)

  function puedeVerUzdi(id: number | null | undefined): boolean {
    if (esGlobal.value) return true
    if (id === null || id === undefined) return false
    return id === uzdiId.value
  }

  function filtrarPorUzdi<T extends ConUzdi>(rows: T[]): T[] {
    if (esGlobal.value) return rows
    return rows.filter((row) => puedeVerUzdi(row.uzdi_id))
  }

  return { uzdiId, uzdiActual, esGlobal, puedeVerUzdi, filtrarPorUzdi }
}
