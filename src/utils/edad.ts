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
  const hoy = new Date(referencia.getFullYear(), referencia.getMonth(), referencia.getDate())
  let anios = hoy.getFullYear() - nacimiento.getFullYear()
  let meses = hoy.getMonth() - nacimiento.getMonth()
  let dias = hoy.getDate() - nacimiento.getDate()
  if (dias < 0) {
    const diasMesAnterior = new Date(hoy.getFullYear(), hoy.getMonth(), 0).getDate()
    dias += diasMesAnterior
    meses--
  }
  if (meses < 0) { meses += 12; anios-- }
  return { anios, meses, dias }
}

export function edadCumplida(fechaNacimiento?: string, referencia = new Date()): number {
  return fechaNacimiento ? calcularEdadExacta(fechaNacimiento, referencia)?.anios ?? 0 : 0
}

export function etiquetaEdad(fechaNacimiento?: string, referencia = new Date()): string {
  const edad = fechaNacimiento ? calcularEdadExacta(fechaNacimiento, referencia) : null
  return edad ? `${edad.anios} años, ${edad.meses} meses y ${edad.dias} días` : '—'
}
