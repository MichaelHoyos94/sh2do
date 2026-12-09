# STD-20 — Compartir un plan mediante enlace · Plan de implementación

> **Spec:** STD-20 en Jira (épica STD-5), refinada el 08-12-2026 · **Backlog:** US-009
> **Depende de:** STD-19 (módulo `plans`, `plansService.assertOpen`, detalle del plan). Reutiliza `shared/security/tokens.ts` (`generateToken`, `hashToken`) de STD-6.
> **Estado del plan:** aprobado el 08-12-2026.

---

## 1. Objetivo

Que el creador de un plan obtenga un **enlace público** con un token no predecible y lo **copie** con un botón, para compartirlo por fuera de la aplicación. Crea la tabla `plan_share_links` y el módulo `share-links`, que usarán STD-21 (vista anónima) y STD-24 (revocar y regenerar).

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Generar el enlace de un plan propio y abierto, bajo demanda | Abrir el enlace / vista anónima del plan (STD-21) |
| Mostrar la URL una vez, con botón "Copiar enlace" y aviso de copiado | Revocar o regenerar el enlace (STD-24) |
| Saber si el plan ya tiene enlace y cuándo se creó | Responder `voy` / `no voy` (STD-22) |
| Un único enlace vigente por plan | Mensajería, correo o botones de redes sociales |

## 3. Decisiones del refinamiento

Copiadas en la sección "Refinamiento" de STD-20 en Jira.

| # | Decisión |
|---|---|
| R-01 | **La URL se muestra una sola vez** (decisión del responsable, 08-12-2026). Solo se guarda el hash SHA-256 del token (product.md RNF de seguridad, constitución §7). La URL va solo en la respuesta de `POST`; después, `GET` informa que el plan tiene enlace y su `createdAt`, sin token ni URL. Si el creador la pierde, la recupera regenerando con STD-24. |
| R-02 | **Bajo demanda:** crear un plan no crea su enlace. El creador pulsa "Obtener enlace" en el detalle. |
| R-03 | **Un único enlace vigente por plan** (RN-PLA-2): vigente = `revoked_at IS NULL`. Con uno vigente, `POST` responde `409 SHARE_LINK_EXISTS`. Como el modelo no lo puede expresar, el servicio lo valida dentro de una transacción que **bloquea la fila del plan** (`SELECT … FOR UPDATE`), así dos peticiones simultáneas no crean dos enlaces (constitución §5). |
| R-04 | **Token no predecible:** `generateToken()` (32 bytes de `crypto.randomBytes`, base64url, 43 caracteres). En la BD solo `hashToken(token)`. El token no se registra en logs. |
| R-05 | **URL:** `${APP_URL}/p/${token}`, armada en el backend con `env.APP_URL` (como los enlaces de los correos). La ruta `/p/:token` la implementa STD-21; hasta entonces el frontend muestra su página de "no encontrada". |
| R-06 | **Solo el creador** (RN-PRO-2): `GET` y `POST` sobre un plan ajeno o inexistente → `404 NOT_FOUND`; id no numérico → `404`; sin sesión → `401`. No se exige correo verificado: solo un verificado pudo crear el plan (STD-19 R-02). |
| R-07 | **Plan cerrado:** `POST` sobre un plan cancelado o pasado → `409 PLAN_CANCELLED` / `PLAN_FINISHED` con `plansService.assertOpen`. `GET` funciona en cualquier estado. |
| R-08 | **Copiado:** campo de solo lectura "Enlace para compartir" con la URL y botón "Copiar enlace" (`navigator.clipboard.writeText`). Al copiar se anuncia "Enlace copiado." en un `role="status"`; si falla, "No se pudo copiar. Selecciona el enlace y cópialo a mano." Aviso fijo: "Copia el enlace ahora: por seguridad no se volverá a mostrar." Sin librería de toasts. |
| R-09 | **Sin mensajería:** solo copiar. Se verifica en la revisión (no hay código que probar). |

## 4. Diseño

### 4.1 Backend

**Módulo nuevo `share-links`**

| Archivo | Contenido |
|---|---|
| `modules/share-links/share-links.routes.ts` | `Router({ mergeParams: true })`: `GET /` y `POST /`. Se monta desde `plans.routes.ts` como `plansRoutes.use('/:planId/share-link', validatePlanId, shareLinksRoutes)`, así hereda `requireAuth` y la validación del id |
| `modules/share-links/share-links.controller.ts` | `GET` → `200 { shareLink: { createdAt } \| null }`; `POST` → `201 { url, createdAt }` |
| `modules/share-links/share-links.service.ts` | `getStatus(userId, planId)` y `create(userId, planId)` (R-01 a R-07) |
| `modules/share-links/share-links.repository.ts` | Único acceso a Prisma para `plan_share_links`: `findActive(planId, tx?)`, `create(tx, { planId, tokenHash, now })` |

**Cambio en `plans`** (frontera entre módulos, constitución §4.2)

- `plansService.requireOwned(userId, planId, tx?)`: devuelve la entidad `Plan` propia o lanza `404`. Con `tx`, bloquea la fila con `SELECT … FOR UPDATE` (vía `plansRepository`) antes de leerla. `findOwnedOrThrow` pasa a usarlo.

**Flujos**

1. **Consultar:** `requireOwned` (`404`) → `findActive(planId)` → `200 { shareLink: link ? { createdAt } : null }`.
2. **Generar:** transacción: `requireOwned(userId, planId, tx)` (bloqueo, `404`) → `assertOpen(plan, now)` (`409`) → si hay vigente, `409 SHARE_LINK_EXISTS` → `token = generateToken()` → guardar `hashToken(token)` → `201 { url: \`${env.APP_URL}/p/${token}\`, createdAt }`.

"Ahora" sale de `clock.now()`.

**Error nuevo** en `shared/http/problem.ts`: `SHARE_LINK_EXISTS` (409, "Enlace ya creado", "Este plan ya tiene un enlace para compartir."). Se reutilizan `NOT_FOUND`, `UNAUTHENTICATED`, `PLAN_CANCELLED` y `PLAN_FINISHED`.

### 4.2 Frontend (feature `plans`)

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) | Genera también `src/api/generated/std-20.ts`; tipos exportados en `api/types.ts` |
| `features/plans/plansApi.ts`, `usePlans.ts` | `getShareLink`, `createShareLink`; `useShareLink(id)` con `['plans', id, 'share-link']`; `useCreateShareLink(id)`, que al terminar actualiza esa consulta y, ante un `409`, la invalida junto con `['plans', id]` |
| `features/plans/ShareLinkSection.tsx` | Sección "Compartir" del detalle (ver estados abajo) |
| `features/plans/PlanDetailPage.tsx` | Muestra `<ShareLinkSection plan={plan} />` debajo de la tarjeta del plan |

**Estados de `ShareLinkSection`** (encabezado "Compartir"):

| Situación | Se muestra |
|---|---|
| Cargando / error al consultar | "Cargando enlace…" / `Alert` con el error |
| Recién generado (dato de la mutación) | Aviso R-08, campo de solo lectura con la URL (se selecciona al enfocarlo), botón "Copiar enlace" y mensaje de copiado o de fallo |
| Ya tiene enlace (y no se generó en esta visita) | "Este plan ya tiene un enlace para compartir, creado el {fecha en la zona del perfil}. Por seguridad, la URL solo se muestra al generarla." |
| Sin enlace y `state = active` | "Genera un enlace para que tus amigos vean el plan." + botón "Obtener enlace" (deshabilitado mientras se genera) |
| Sin enlace y plan cerrado | "Un plan cancelado o finalizado no se puede compartir." |
| Error al generar (`409`, red…) | `Alert` con `describeError` |

**Accesibilidad:** `section` con encabezado, campo con `label`, mensajes en `role="status"` / `role="alert"`, botones nativos con foco visible, sin depender del color, usable a 360 px (la URL hace `break-all` o el campo ocupa el ancho).

## 5. Datos

Se añade a `schema.prisma` **tal cual** está en `sh2do-model.json`:

- **`plan_share_links`** (modelo `PlanShareLink`): `id`, `plan_id`, `token_hash` (VARCHAR 64, único), `revoked_at` (nullable), `created_at`. Índice `idx_plan_links_plan (plan_id)`. FK `plan_id` → `plans.id` con `CASCADE` en update y delete (como el modelo). Relación inversa `shareLinks` en `Plan`.
- **Migración nueva:** `add_plan_share_links`.

**Sin desviaciones del modelo**: `sh2do-model.json` no se modifica. `revoked_at` no se escribe en esta feature (STD-24), pero ya define qué es "vigente".

## 6. API

Contrato completo en `contracts/openapi.yaml`. Rutas bajo `/api/v1`, con sesión.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /plans/{planId}/share-link` | ¿El plan tiene enlace vigente? | `200` `ShareLinkStatus` | 401, 404 |
| `POST /plans/{planId}/share-link` | Genera el enlace y devuelve la URL (única vez) | `201` `ShareLinkCreated` | 401, 404, 409 |

## 7. Dependencias

Ninguna nueva.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend | Frontend |
|---|---|---|
| CA-01 Enlace único y copiable | `POST` → `201` con `url` = `APP_URL/p/<token>`; un segundo `POST` → `409 SHARE_LINK_EXISTS` y sigue habiendo una fila; dos `POST` simultáneos → un `201` y un `409`; `GET` antes (`null`) y después (`createdAt`) | "Obtener enlace" muestra la URL; "Copiar enlace" llama a `clipboard.writeText` con la URL y anuncia "Enlace copiado."; si falla, el mensaje de copia manual; con enlace existente se muestra el aviso sin botón; un `409` muestra el mensaje |
| CA-02 Token no predecible | El token de la URL tiene 43 caracteres base64url; en la BD `token_hash = sha256(token)` y el token no aparece; dos planes reciben tokens distintos; `GET` no devuelve token ni URL | — |
| CA-03 Sin mensajería | — (revisión: solo existe la acción de copiar) | — |
| Autorización y estado (R-06, R-07) | `GET`/`POST` de un plan ajeno → `404` sin crear filas; id no numérico → `404`; sin sesión → `401`; plan cancelado → `409 PLAN_CANCELLED`; plan pasado (reloj adelantado) → `409 PLAN_FINISHED`; `GET` de un plan cerrado → `200` | Plan cerrado sin enlace: texto sin botón |

Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
2. **Fase 2:** prueba de humo a través del proxy de Vite.
3. **Fase 3:** `qa-reviewer`.
4. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-20 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (08-12-2026)

Veredicto: **aprobado con observaciones** (1 mayor y 5 menores).

| Hallazgo | Decisión |
|---|---|
| M-1 Al generar el enlace se perdía el foco y la URL no se anunciaba | Corregido: el campo "Enlace para compartir" recibe el foco (`autoFocus`) y queda seleccionado. Prueba en `ShareLinkSection.test.tsx` (`toHaveFocus` y selección completa) |
| m-1 "Enlace copiado." podía no anunciarse, y no se repetía al copiar de nuevo | Corregido: la región `role="status"` está siempre montada (junto al botón) y solo cambia su texto; el estado se limpia antes de cada copiado |
| m-2 Faltaba un espacio en `schema.prisma` (`@unique@map`) | Corregido; `prisma format --check` y `prisma validate` sin cambios de esquema |
| m-3 El invariante depende de que el `FOR UPDATE` sea la primera lectura de la transacción | Documentado en `share-links.service.ts`. La prueba de concurrencia ya falla sin el bloqueo (verificado por el backend: `[201, 201]`) |
| m-4 Un timeout aislado de una prueba con el contenedor cargado | Aceptado sin cambios por el responsable |
| m-5 Sin sesión, `/p/{token}` redirige a `/login` | Aceptado sin cambios: STD-21 crea la ruta pública |
