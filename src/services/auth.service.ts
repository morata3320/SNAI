import api from './api'
import { ENDPOINTS, USE_MOCK } from './backend-contract'

export interface LoginResponse {
  token: string
  user: Record<string, unknown>
}

type Dict = Record<string, unknown>

function comoObjeto(value: unknown): Dict {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {}
}

function sinSecretos(value: Dict): Dict {
  const limpio = { ...value }
  for (const key of Object.keys(limpio)) {
    if (/password|contrasena|contraseña|secret|token|hash|salt/i.test(key)) delete limpio[key]
  }
  return limpio
}

/** Solo se usa para pintar la interfaz, NUNCA para comprobar permisos del backend. */
function claimsJwt(token: string): Dict {
  try {
    const payload = token.split('.')[1]
    if (!payload) return {}
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    return comoObjeto(JSON.parse(atob(base64)))
  } catch {
    return {}
  }
}

function idDeRol(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  const role = comoObjeto(value)
  if (Object.keys(role).length) {
    // Los perfiles reales exponen códigos como ADM. El código tiene prioridad:
    // `prfl_id` pertenece al catálogo backend y no equivale a `tppr_id` del frontend.
    return idDeRol(role.rol_codigo ?? role.codigo ?? role.code ?? role.nombre)
      ?? idDeRol(role.tppr_id ?? role.role_id ?? role.rol_id ?? role.id)
  }
  if (typeof value !== 'string') return undefined
  const normal = value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const codigo = normal.replace(/[^a-z0-9]/g, '')
  if (['sadm', 'superadm', 'superadmin', 'superadministrador'].includes(codigo)) return 4
  if (['adm', 'admin', 'administrador'].includes(codigo)) return 3
  if (['coord', 'coor', 'coordinador'].includes(codigo)) return 2
  if (['ts', 'tsoc', 'tsocial', 'trabajadorsocial'].includes(codigo)) return 1
  if (['psi', 'psic', 'psicologo'].includes(codigo)) return 6
  if (['edu', 'educ', 'educador'].includes(codigo)) return 7
  if (['jur', 'juri', 'juridico', 'abogado'].includes(codigo)) return 8
  if (['cons', 'consulta', 'consultor', 'usuario'].includes(codigo)) return 5
  if (/super.?admin/.test(normal)) return 4
  if (/administrador|^admin$/.test(normal)) return 3
  if (/coordina/.test(normal)) return 2
  if (/trabajador.?social|^tsocial$/.test(normal)) return 1
  if (/psicolog/.test(normal)) return 6
  if (/educad/.test(normal)) return 7
  if (/juridic|abogad/.test(normal)) return 8
  return undefined
}

function normalizarSesion(raw: unknown, login: string): LoginResponse {
  const payload = comoObjeto(raw)
  const tokens = comoObjeto(payload.tokens)
  const sesion = comoObjeto(payload.sesion)
  const token = [payload.token, payload.access_token, payload.accessToken, payload.jwt,
    tokens.access_token, tokens.accessToken, sesion.token, sesion.access_token, sesion.accessToken]
    .find((valor): valor is string => typeof valor === 'string' && valor.length > 0)

  if (!token) throw new Error('El servidor respondió al login, pero no devolvió un token JWT de acceso.')

  const claims = claimsJwt(token)
  const usuario = comoObjeto(
    payload.user ?? payload.usuario ?? payload.usuarioActual ?? payload.profile ?? sesion.user ?? sesion.usuario,
  )
  const perfilRaw = payload.perfil ?? sesion.perfil ?? usuario.perfil ?? claims.perfil
  const perfil = comoObjeto(perfilRaw)
  // La respuesta de login tiene prioridad sobre los claims del token.
  const merged = sinSecretos({ ...claims, ...usuario })
  const listaRoles = Array.isArray(merged.roles) ? merged.roles : []
  const listaIds = Array.isArray(merged.roles_ids) ? merged.roles_ids : []
  const codigoPerfil = perfil.rol_codigo ?? perfil.codigo ?? payload.rol_codigo ?? merged.rol_codigo
  const perfilId = Number(perfil.prfl_id ?? perfil.id ?? payload.prfl_id ?? merged.prfl_id)
  const esAdminSeleccionado = login.trim().toLowerCase() === 'admin' && perfilId === 1
  const rolDelPerfil = typeof perfilRaw === 'string' ? idDeRol(perfilRaw) : idDeRol(codigoPerfil)
  const roleId = rolDelPerfil
    // Compatibilidad temporal confirmada por backend: prfl_id=1 es ADM.
    // Se prioriza sobre claims genéricos, exclusivamente para la cuenta admin.
    ?? (esAdminSeleccionado ? 3 : undefined)
    ?? idDeRol(merged.tppr_id ?? merged.tpprId ?? merged.rol_id ?? merged.role_id)
    ?? idDeRol(merged.rol ?? merged.role)
    ?? idDeRol(listaIds[0]) ?? idDeRol(listaRoles[0])
  const id = Number(merged.id ?? merged.user_id ?? merged.userId ?? merged.sub)
  const uzdi = comoObjeto(merged.uzdi)
  const uzdiId = Number(merged.uzdi_id ?? merged.uzdiId ?? uzdi.id)
  const normalizedUser: Dict = {
    ...merged,
    login: merged.login ?? merged.username ?? login,
    nombres: merged.nombres ?? merged.nombre ?? login,
    apellidos: merged.apellidos ?? merged.apellido ?? '',
    // `tppr_id` es tipo de persona, no un rol. La interfaz conserva el rol
    // autorizado aparte para no convertir tipos institucionales en privilegios.
    ui_role_id: roleId ?? 5,
    acciones_backend: Array.isArray(payload.acciones) ? payload.acciones : [],
    perfiles_disponibles: Array.isArray(payload.perfilesDisponibles) ? payload.perfilesDisponibles : [],
  }
  if (Number.isInteger(id) && id > 0) normalizedUser.id = id
  if (Number.isInteger(uzdiId) && uzdiId > 0) normalizedUser.uzdi_id = uzdiId
  if (Number.isInteger(perfilId) && perfilId > 0) normalizedUser.prfl_id = perfilId
  if (typeof codigoPerfil === 'string' && codigoPerfil.trim()) {
    normalizedUser.rol_codigo = codigoPerfil.trim().toUpperCase()
  }
  return { token, user: normalizedUser }
}

function payloadLogin(login: string, password: string): Dict {
  const loginNormalizado = login.trim()
  const payload: Dict = { login: loginNormalizado, password }
  // Ajuste temporal y acotado al backend real. No altera JWT ni permisos:
  // solicita el perfil ADM que el servidor ya autorizó para esta cuenta.
  if (!USE_MOCK && loginNormalizado.toLowerCase() === 'admin') payload.prfl_id = 1
  return payload
}


/** La respuesta de /auth/me define el perfil efectivo y las acciones del token nuevo. */
async function completarSesionDesdeBackend(sesion: LoginResponse): Promise<LoginResponse> {
  const { data: me } = await api.get<unknown>(ENDPOINTS.auth.me, {
    headers: { Authorization: `Bearer ${sesion.token}` },
  })
  const actual = comoObjeto(me)
  const perfil = comoObjeto(actual.perfil)
  const usuario = sinSecretos(comoObjeto(actual.user))
  const codigo = perfil.codigo ?? perfil.rol_codigo
  const rol = idDeRol(codigo)
  sesion.user = {
    ...sesion.user,
    ...usuario,
    prfl_id: Number(perfil.id ?? sesion.user.prfl_id),
    rol_codigo: typeof codigo === 'string' ? codigo.toUpperCase() : 'CONS',
    ui_role_id: rol ?? 5,
    acciones_backend: Array.isArray(actual.acciones) ? actual.acciones : [],
    perfiles_disponibles: Array.isArray(actual.perfilesDisponibles) ? actual.perfilesDisponibles : [],
    alcance: typeof actual.alcance === 'string' ? actual.alcance : 'uzdi',
    sede: actual.sede ?? null,
  }
  return sesion
}

export const authService = {
  async login(login: string, password: string): Promise<LoginResponse> {
    const { data } = await api.post<unknown>(ENDPOINTS.auth.login, payloadLogin(login, password))
    const sesion = normalizarSesion(data, login)
    // Consultar perfil, sede y permisos del token recién emitido.
    if (!USE_MOCK) return completarSesionDesdeBackend(sesion)
    return sesion
  },

  async logout(token: string): Promise<void> {
    await api.post(ENDPOINTS.auth.logout, {}, {
      headers: { Authorization: `Bearer ${token}` },
    })
  },

  /** Cambia solo a un perfil ya asignado y validado por el backend. */
  async cambiarPerfilActivo(prflId: number, login: string): Promise<LoginResponse> {
    const { data } = await api.post<unknown>('/auth/active-profile', { prfl_id: prflId })
    // La respuesta del switch no incluye user ni perfilesDisponibles.
    // Obtenerlos con el token nuevo antes de reemplazar la sesión local.
    return completarSesionDesdeBackend(normalizarSesion(data, login))
  },
}
