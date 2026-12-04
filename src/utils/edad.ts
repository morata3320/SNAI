/** Cálculos calendarios, sin redondear por cercanía del cumpleaños. */
export interface EdadExacta { anios: number; meses: number; dias: number }

function fechaLocal(iso: string): Date | null {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return null
  const fecha = new Date(y, m - 1, d)
  return fecha.getFullYear() === y && fecha.getMonth() === m - 1 && fecha.getDate() === d ? fecha : null
}

/** Devuelve edad completa para una fecha de referencia (hoy por defecto). */
export function calcularEdadExacta(fechaNacimiento: string, referencia = new Date()): EdadExacta | null {
  const nacimiento = fechaLocal(fechaNacimiento)
  if (!nacimiento || nacimiento > referencia) return null
  const nacimientoValido = nacimiento
  const hoy = new Date(referencia.getFullYear(), referencia.getMonth(), referencia.getDate())
  // Calcula aniversarios por calendario, evitando días negativos al cruzar
  // meses cortos (p. ej. un nacimiento el 31 de enero y referencia el 1 de marzo).
  function sumarMeses(mesesTotales: number): Date {
    const base = new Date(nacimientoValido.getFullYear(), nacimientoValido.getMonth() + mesesTotales, 1)
    const ultimoDia = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate()
    return new Date(base.getFullYear(), base.getMonth(), Math.min(nacimientoValido.getDate(), ultimoDia))
  }
  let anios = hoy.getFullYear() - nacimiento.getFullYear()
  if (sumarMeses(anios * 12) > hoy) anios--
  let meses = 0
  while (meses < 11 && sumarMeses(anios * 12 + meses + 1) <= hoy) meses++
  const aniversario = sumarMeses(anios * 12 + meses)
  const inicioUTC = Date.UTC(aniversario.getFullYear(), aniversario.getMonth(), aniversario.getDate())
  const finalUTC = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const dias = Math.floor((finalUTC - inicioUTC) / 86_400_000)
  return { anios, meses, dias }
}

export function edadCumplida(fechaNacimiento?: string, referencia = new Date()): number {
  return fechaNacimiento ? calcularEdadExacta(fechaNacimiento, referencia)?.anios ?? 0 : 0
}

export function etiquetaEdad(fechaNacimiento?: string, referencia = new Date()): string {
  const edad = fechaNacimiento ? calcularEdadExacta(fechaNacimiento, referencia) : null
  return edad ? `${edad.anios} años, ${edad.meses} meses y ${edad.dias} días` : '—'
}
