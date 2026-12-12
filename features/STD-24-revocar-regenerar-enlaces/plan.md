# STD-24 — Revocar y regenerar enlaces · Plan de implementación

> **Spec:** STD-24 en Jira (épica STD-5), refinada el 11-12-2026 · **Backlog:** US-013
> **Depende de:** STD-20 (`share-links`, `ShareLinkSection`, `generateToken`/`hashToken`), STD-21/22 (`resolvePlanId` ya filtra `revoked_at IS NULL`), STD-23 (acceso de los asistentes sin enlace), STD-19 (`requireOwned`, `assertOpen`).
> **Estado del plan:** aprobado el 11-12-2026.

---

## 1. Objetivo

Que el creador de un plan pueda **revocar** el enlace vigente, para que deje de funcionar de inmediato, y **regenerarlo**, para obtener un enlace nuevo con otro token, sin que nadie pierda su respuesta ni el acceso desde `Mis planes`.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Revocar el enlace vigente (cualquier estado del plan) | Cambiar la respuesta sin enlace vigente (sigue siendo desde `/p/{token}`) |
| Regenerar: revocar y crear uno nuevo en una operación (plan activo) | Historial de enlaces, caducidad automática |
| Botones con diálogo de confirmación en la sección "Compartir" | Avisar a los asistentes de la revocación (STD-26 solo cubre fecha, hora, ubicación y cancelación) |

## 3. Decisiones del refinamiento

Copiadas en la sección "Refinamiento" de STD-24 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Revocar:** `DELETE /plans/{planId}/share-link` marca `revoked_at = now` en el enlace vigente; la fila se conserva. Desde ese momento `GET /share-links/{token}` y `GET`/`PUT …/rsvp` responden el `404` uniforme "Este enlace no está disponible." (ya lo hace `resolvePlanId`; no hay caché: `Cache-Control: no-store`). **Idempotente:** sin enlace vigente responde igual, `204`. Se permite con el plan en **cualquier estado** (cortar la vista anónima de un plan cancelado o pasado). |
| R-02 | **Regenerar:** `POST /plans/{planId}/share-link/regenerate`, en una transacción: revoca el vigente (si lo hay) y crea uno nuevo con `generateToken()`. Responde `201 { url, createdAt }` como `POST /share-link`: la URL se entrega **una sola vez** (STD-20 R-01; así se recupera una URL perdida). Solo con el plan **activo** → `409 PLAN_CANCELLED` / `PLAN_FINISHED`. Sin enlace vigente también funciona (equivale a generar). |
| R-03 | **Token distinto:** 32 bytes aleatorios nuevos; la unicidad de `token_hash` (`@unique`) lo garantiza en la BD. Nunca se reutiliza ni se "reactiva" un enlace revocado. |
| R-04 | **Concurrencia:** revocar y regenerar abren la transacción con `plansService.requireOwned(userId, planId, tx)` (`SELECT … FOR UPDATE`, primera lectura), igual que `create`. Así generar, regenerar y revocar se serializan: nunca quedan dos enlaces vigentes. |
| R-05 | **Solo el creador** (RN-PRO-2): plan ajeno, inexistente o del que solo soy asistente → `404`; sin sesión → `401`. No se exige correo verificado (STD-20 R-06). |
| R-06 | **Respuestas y `Mis planes` intactos** (RN-PLA-5): no se toca `plan_participants`. El acceso de los asistentes ya no depende del enlace (STD-23 R-05). |
| R-07 | **Confirmación** con `AlertDialog` (patrón `CancelPlanDialog`). Revocar: "¿Revocar el enlace?" / "El enlace actual dejará de funcionar de inmediato. Quienes ya respondieron conservan su respuesta y el acceso desde Mis planes." / "Sí, revocar". Regenerar: "¿Generar un enlace nuevo?" / "El enlace actual dejará de funcionar de inmediato y se creará otro. Quienes ya respondieron conservan su respuesta y el acceso desde Mis planes." / "Sí, generar nuevo". |

## 4. Diseño

### 4.1 Backend (`share-links`)

**Rutas nuevas** (en `shareLinksRoutes`, montado bajo `/plans/:planId/share-link`: hereda `requireAuth` y `validatePlanId`)

| Ruta | Respuesta |
|---|---|
| `DELETE /api/v1/plans/{planId}/share-link` | `204` sin cuerpo |
| `POST /api/v1/plans/{planId}/share-link/regenerate` | `201 { url, createdAt }` |

**Cambios por archivo**

| Archivo | Cambio |
|---|---|
| `share-links.repository.ts` | `revokeActive(tx, planId, now)`: `updateMany({ where: { planId, revokedAt: null }, data: { revokedAt: now } })` |
| `share-links.service.ts` | `revoke(userId, planId)`: transacción → `requireOwned(…, tx)` → `revokeActive`. `regenerate(userId, planId)`: transacción → `requireOwned(…, tx)` → `assertOpen` → `revokeActive` → crear como `create` (extraer un helper privado común para no duplicar la creación y el armado de la URL) |
| `share-links.controller.ts` / `share-links.routes.ts` | `revokeShareLink` (`res.status(204).end()`), `regenerateShareLink` (`201`) |

**Orden de comprobación:** `401` → `404` (id inválido, plan ajeno o inexistente) → (`regenerate`) `409` → cambio.

### 4.2 Frontend (`features/plans`)

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) | Genera `src/api/generated/std-24.ts` |
| `plansApi.ts`, `usePlans.ts` | `revokeShareLink(id)`, `regenerateShareLink(id)`; `useRevokeShareLink(id)` (al terminar, `['plans', id, 'share-link']` pasa a `{ shareLink: null }`) y `useRegenerateShareLink(id)` (al terminar, `{ shareLink: { createdAt } }`; ante `409`, invalida el enlace y el plan, como `useCreateShareLink`) |
| `ShareLinkDialog.tsx` (nuevo) | Diálogo de confirmación genérico (título, descripción, texto del botón de confirmación, `pending`), con el patrón de `CancelPlanDialog` |
| `ShareLinkSection.tsx` | Ver estados abajo |

**Estados de `ShareLinkSection`** (lo nuevo en negrita):

| Situación | Se muestra |
|---|---|
| Recién generado o **regenerado** | La URL de la **última** generación (aviso, campo de solo lectura, "Copiar enlace"), como en STD-20; **además "Generar enlace nuevo" y "Revocar enlace"** |
| Con enlace vigente, plan activo | Texto de STD-20 (creado el …) **+ "Generar enlace nuevo" y "Revocar enlace"** |
| Con enlace vigente, plan cerrado | Texto de STD-20 **+ solo "Revocar enlace"** |
| **Recién revocado** | "Enlace revocado: ya no funciona." en `role="status"` que recibe el foco (el botón desaparece); debajo, el estado sin enlace (STD-20: "Obtener enlace" o "no se puede compartir") |
| Error de revocar o regenerar | `Alert` con el mensaje |

Tras revocar ya no se muestra ninguna URL anterior. Los botones usan `aria-disabled` mientras hay una petición en curso (QA STD-22 m4).

**Accesibilidad:** diálogos de Radix (foco atrapado, `Escape`, foco de vuelta al disparador), botones con texto explícito, mensajes con `role="status"` / `role="alert"`, 360 px.

## 5. Datos

Sin cambios de esquema ni de `sh2do-model.json`: `plan_share_links.revoked_at` existe desde STD-20 y el modelo ya documenta "Revocación sin afectar asistentes confirmados".

## 6. API

Contrato completo en `contracts/openapi.yaml`.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `DELETE /plans/{planId}/share-link` | Revocar el enlace vigente | `204` | 401, 404 |
| `POST /plans/{planId}/share-link/regenerate` | Revocar y crear uno nuevo | `201` `ShareLinkCreated` | 401, 404, 409 |

## 7. Dependencias

Ninguna nueva.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend (`test/share-links-revoke.test.ts`) | Frontend |
|---|---|---|
| CA-01 Solo el creador | `DELETE` y `regenerate`: plan ajeno → `404`; asistente `going` → `404`; id no numérico → `404`; sin sesión → `401`; en todos los casos el enlace sigue vigente | Los botones solo están en la sección "Compartir", que solo ve el creador (STD-23) |
| CA-02 El enlace anterior deja de funcionar de inmediato | Tras `DELETE`, `GET /share-links/{token}` → `404` y `PUT …/rsvp` → `404`; tras `regenerate`, el token viejo → `404` y el nuevo → `200`; `GET /share-link` → `null` tras revocar; revocar sin enlace → `204`; revocar un plan cancelado → `204`; `regenerate` de un plan cancelado / pasado → `409` sin revocar el vigente | Revocar: confirmación, aviso "Enlace revocado: ya no funciona." con foco y vuelta a "Obtener enlace"; "Volver" en el diálogo no llama a la API; error en `Alert` |
| CA-03 El nuevo token es distinto | `regenerate` → `201` con URL distinta de la anterior; en la BD hay un solo enlace vigente y el anterior tiene `revoked_at`; dos `regenerate` simultáneos dejan un solo enlace vigente | Regenerar: confirmación y se muestra la nueva URL con "Copiar enlace" |
| CA-04 No se pierden las respuestas ni el acceso desde `Mis planes` | Tras revocar y tras regenerar: `plan_participants` sin cambios, el asistente `going` sigue en `GET /plans` y `GET /plans/{id}` → `200`, `GET /plans/{id}/participants` igual que antes | Texto de los diálogos (R-07) |

Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
2. **Fase 2:** prueba de humo por el proxy de Vite.
3. **Fase 3:** `qa-reviewer`.
4. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-24 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (11-12-2026)

Veredicto: **aprobado con observaciones** (1 mayor y 6 menores).

| Hallazgo | Decisión |
|---|---|
| M1 "Enlace copiado." (o el error de copiado) seguía visible junto a una URL nueva que no se había copiado | Corregido: el resultado del copiado queda atado a su URL, así que no se arrastra al regenerar ni al revocar y volver a generar. Prueba nueva en `ShareLinkSection.test.tsx` |
| m2 Al regenerar con una URL ya visible, el campo no recibía el foco ni se seleccionaba | Corregido: el campo se vuelve a montar con cada URL (`key`). Además, `ShareLinkDialog` ya no devuelve el foco al disparador tras confirmar (Radix lo hacía con retraso y se lo quitaba al resultado); si la petición falla, el foco vuelve al disparador. Las pruebas comprueban el foco y la selección tras regenerar, y el foco tras un error al revocar |
| m1 Revocar y regenerar no se bloquean entre sí mientras hay una petición en curso | Aceptado sin cambios por el responsable |
| m3 Faltan pruebas de revocar un plan pasado y de que un `409` conserva justo el enlace anterior | Aceptado sin cambios por el responsable |
| m4 La prueba del `409` al regenerar no comprueba que se refresque el estado | Aceptado sin cambios por el responsable |
| m5 `std-24.ts` se genera pero los tipos vienen de `std-20` (esquema idéntico); estilo de imports en la prueba | Aceptado sin cambios; los imports de la prueba quedaron unificados al corregir m2 |
| m6 Sin texto de progreso ("Revocando…") en los botones | Aceptado sin cambios por el responsable |
