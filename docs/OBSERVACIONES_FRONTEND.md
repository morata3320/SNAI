# Observaciones UZDI/SNAI — implementación frontend

Fecha de verificación: 2026-12-04.

## Implementado

- El rol de interfaz se toma del perfil activo autorizado (`rol_codigo`/`prfl_id`) y se conserva separado de `tppr_id`, que es únicamente tipo institucional.
- Se reconocen `SADM`, `ADM`, `CORD`, `LEGAL`, `EDUC` y `CONS`; `SADM` no se infiere a partir de un tipo de persona.
- Mi Perfil permite cambiar al perfil activo mediante `POST /auth/active-profile`, solamente entre perfiles devueltos por el backend.
- El cambio de contraseña usa `POST /auth/change-password`, con la contraseña actual, nueva y confirmación; no persiste claves.
- Se añadió búsqueda local accesible de adolescentes con normalización de acentos, debounce, teclado y selección; solo busca resultados ya autorizados por `GET /adolescente`.
- Adolescentes permite filtrar por edad exacta, mínima y máxima. La edad se calcula por años, meses y días completos, sin redondeos.
- Reportes añade métricas por infracción, distinguiendo expedientes de adolescentes únicos.
- Los CRUD genéricos disponen de una acción **Ver** independiente de **Editar**.

## Pendiente de backend o decisión institucional

- El filtrado territorial efectivo debe imponerse en el backend; el frontend no lo declara como una garantía.
- No se activó una agrupación Centro Norte/Centro Sur: el catálogo/identificadores no prueba una equivalencia institucional autorizada.
- Fichas social y psicológica no incorporan plantillas clínicas ni persistencia adicional sin DTO institucional.
- La matriz `/permiso` continúa en consulta en modo real: OpenAPI no documenta una mutación que represente permisos efectivos por perfil.
- No se realizó login ni escrituras contra producción porque no se proporcionaron credenciales de prueba.
