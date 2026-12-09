# STD-19 — Crear, editar y cancelar un plan · Plan de implementación

> **Spec:** STD-19 en Jira (épica STD-5), refinada el 08-12-2026 · **Backlog:** US-008
> **Depende de:** STD-6 (sesión, `requireAuth`, `requireVerifiedEmail`, cliente HTTP y layout privado). Reutiliza `shared/time.ts` y `shared/clock.ts` (STD-8, STD-15).
> **Estado del plan:** aprobado el 08-12-2026.

---

## 1. Objetivo

Que un usuario con sesión y correo verificado pueda **crear** un plan (título, fecha y hora obligatorios; ubicación, descripción y notas opcionales), **consultarlo**, **editarlo** y **cancelarlo**. Es la primera feature de la épica de planes: crea las tablas `plans` y `plan_participants` y los módulos `plans` y `participation`, que usarán STD-20 a STD-27.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Crear un plan; el creador queda como participante `voy` (D-10) | Listado / `Mis planes` (STD-23) e historial (STD-27) |
| Detalle del plan (solo el creador en esta feature) | Enlace para compartir y vista anónima (STD-20, STD-21) |
| Editar título, fecha, hora, ubicación, descripción y notas | Responder `voy` / `no voy` y ver las respuestas (STD-22) |
| Cancelar el plan (irreversible), con confirmación | Recordatorios del plan (STD-25) |
| Bloquear la edición y la cancelación de un plan cancelado o pasado | Avisos de cambio o cancelación a participantes y `plan_change_events` (STD-26) |
| Enlace "Nuevo plan" en la cabecera | Eliminar planes |

## 3. Decisiones del refinamiento

Se copian también a la sección "Refinamiento" de STD-19 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Sin listado** (decisión del responsable, 08-12-2026). Tras crear se navega al detalle. El listado llega con STD-23. La cabecera tiene un enlace "Nuevo plan". |
| R-02 | **Crear exige correo verificado** (decisión del responsable): como el creador queda `voy` y `voy` exige verificación (RN-PRO-3), `POST /plans` responde `403 EMAIL_NOT_VERIFIED` sin verificar. Consultar, editar y cancelar no lo comprueban (solo existen planes de usuarios ya verificados). |
| R-03 | **Campos:** título obligatorio, 1–200 caracteres tras recortar. Ubicación opcional, hasta 255. Descripción y notas opcionales, hasta 5000 cada una. Un opcional vacío tras recortar se guarda `null`. Fecha (`YYYY-MM-DD`, de calendario válida) y hora (`HH:mm`) obligatorias. |
| R-04 | **Zona horaria (D-06):** al crear, el plan guarda la zona del perfil del creador. **Al editar se conserva la zona del plan**: la nueva fecha y hora se interpretan en ella, aunque el creador haya cambiado su zona de perfil después. `starts_at_utc` se recalcula con `toUtcInstant` (Luxon). |
| R-05 | **Plan en el pasado:** crear o editar con un inicio que no es posterior a "ahora" responde `422` en `startTime` ("Elige una fecha y hora futuras."). Si la fecha es inválida, el error va en `startDate`. |
| R-06 | **Creador como `voy` (D-10):** en la misma transacción que crea el plan se inserta su fila en `plan_participants` (`rsvp_status = going`, `responded_at = ahora`), a través de `participationService`. |
| R-07 | **Solo el creador (RN-PRO-2):** consultar, editar o cancelar un plan ajeno o inexistente responde `404 NOT_FOUND` ("Este plan no existe."). En esta feature solo el creador puede ver el detalle; STD-22/23 abren la lectura a los participantes. |
| R-08 | **Estado derivado (D-08, D-11):** la API devuelve `state`: `cancelled` si `status = cancelled`; si no, `finished` cuando `ahora >= starts_at_utc`; si no, `active`. No hay job de archivado (`sh2do-model.json`). |
| R-09 | **Solo lectura:** editar o cancelar un plan cancelado → `409 PLAN_CANCELLED`; un plan pasado → `409 PLAN_FINISHED` (cancelado tiene prioridad). La regla vive en `plansService.assertOpen(plan, now)`, que STD-22 reutilizará para rechazar respuestas (RN-PLA-6). Así se cubre "un plan cancelado no recibe respuestas" en esta feature; la prueba del endpoint de respuestas llega con STD-22. |
| R-10 | **Cancelar** es `POST /plans/{id}/cancel`: `status = cancelled`, `cancelled_at = ahora`. Es irreversible. La interfaz pide confirmación con un `AlertDialog` de Radix (dependencia nueva aprobada por el responsable). |
| R-11 | **Edición parcial (`PATCH`):** solo cambian los campos enviados; `null` borra un opcional; título, fecha y hora no aceptan `null`. Body vacío → `200` sin cambios, pero igualmente `409` si el plan ya no está abierto. |
| R-12 | **Pantalla:** la fecha y la hora se muestran en la **zona del perfil de quien mira** (D-06, constitución §8), a partir de `startsAt`. Si la zona del plan es distinta, se muestra también la hora original: "18:30 (America/Bogota)". El formulario de edición trabaja en la zona del plan y lo indica. |
| R-13 | **Sin avisos en esta feature:** editar o cancelar no crea `plan_change_events` ni notificaciones (STD-26). Hoy el único participante es el creador, que no se avisa a sí mismo (RN-PLA-7). |
| R-14 | **Rutas del frontend:** `/plans/new`, `/plans/:planId` y `/plans/:planId/edit`, privadas. |

## 4. Diseño

### 4.1 Backend

**Módulo nuevo `plans`**

| Archivo | Contenido |
|---|---|
| `modules/plans/plans.routes.ts` | `POST /` (`requireAuth` + `requireVerifiedEmail` + `validateBody`), `GET /:planId`, `PATCH /:planId`, `POST /:planId/cancel`, todas con `requireAuth`. El id se valida antes que el body (lección de STD-8 m2). Montado en `/api/v1/plans` |
| `modules/plans/plans.schemas.ts` | Zod estricto: `createPlanSchema`, `updatePlanSchema`; `toPlanDto(plan, now)` con el `state` derivado |
| `modules/plans/plans.controller.ts` | `201` + `Location` al crear; `200` en el resto |
| `modules/plans/plans.service.ts` | `create`, `getOwned`, `update`, `cancel` y `assertOpen`. Aplica R-02 a R-11 |
| `modules/plans/plans.repository.ts` | Único acceso a Prisma para `plans` |

**Módulo nuevo `participation`** (mínimo)

| Archivo | Contenido |
|---|---|
| `modules/participation/participation.service.ts` | `addCreator(planId, userId, now, tx)` |
| `modules/participation/participation.repository.ts` | Único acceso a Prisma para `plan_participants` |

Sin rutas: STD-22 añadirá las de respuesta.

**Flujos**

1. **Crear:** zona del usuario vía `usersService.getTimezone` → `toUtcInstant(startDate, startTime, zone)` → si no es futuro, `422` → transacción: crear `plans` + `participationService.addCreator(...)` → `201` con `Location: /api/v1/plans/{id}`.
2. **Consultar:** busca por `id` **y** `created_by_user_id` → si no, `404`.
3. **Editar:** carga propio (`404`) → `assertOpen` (`409`) → mezcla los cambios → si cambió la fecha o la hora, recalcula `starts_at_utc` en la zona del plan y exige que sea futuro (`422`) → guarda → `200`.
4. **Cancelar:** carga propio (`404`) → `assertOpen` (`409`) → `status = cancelled`, `cancelled_at = ahora` → `200`.

"Ahora" sale siempre de `clock.now()` para que las pruebas controlen el reloj.

**Errores nuevos** en `shared/http/problem.ts`: `PLAN_CANCELLED` (409, "Plan cancelado", "Este plan está cancelado y ya no se puede modificar.") y `PLAN_FINISHED` (409, "Plan finalizado", "Este plan ya pasó y es de solo lectura."). Se reutilizan `NOT_FOUND`, `VALIDATION_ERROR`, `UNAUTHENTICATED` y `EMAIL_NOT_VERIFIED`.

### 4.2 Frontend: feature nueva `plans`

| Archivo | Contenido |
|---|---|
| `features/plans/plansApi.ts`, `usePlans.ts` | `createPlan`, `getPlan`, `updatePlan`, `cancelPlan`; `useQuery(['plans', id])`; las mutaciones actualizan o invalidan `['plans', id]` |
| `features/plans/PlanForm.tsx` | Título, Fecha, Hora, Ubicación, Descripción y Notas. Validación de UX, `422` por campo, `ErrorSummary` y `aria-live`. En edición indica la zona del plan |
| `features/plans/NewPlanPage.tsx`, `EditPlanPage.tsx` | Usan `PlanForm`; al guardar navegan al detalle. Un `403 EMAIL_NOT_VERIFIED` muestra "Verifica tu correo para crear planes." |
| `features/plans/PlanDetailPage.tsx` | Todos los datos, badge de estado en texto (Activo / Cancelado / Finalizado). "Editar" y "Cancelar plan" solo con `state = active`. `404` → "Este plan no existe". Un `409` al editar o cancelar muestra el mensaje y refresca el plan |
| `features/plans/CancelPlanDialog.tsx` | `AlertDialog`: "¿Cancelar este plan? No se puede deshacer." · "Sí, cancelar plan" / "Volver" |
| `features/plans/format.ts` | Formato de `startsAt` en la zona del perfil con `Intl.DateTimeFormat('es', { timeZone })` y etiqueta de estado. Sin Luxon en el frontend |
| `components/ui/alert-dialog.tsx` | Componente al estilo shadcn sobre `@radix-ui/react-alert-dialog` |
| `app/router.tsx`, `app/AppLayout.tsx` | Rutas de R-14; enlace "Nuevo plan" en la cabecera |
| `package.json` (`gen:api`) | Genera también `src/api/generated/std-19.ts` |

**Accesibilidad:** etiquetas asociadas, `aria-describedby` para indicaciones y errores, errores anunciados con `aria-live`, el diálogo de Radix gestiona foco y `Esc`, estado en texto y no solo color, responsive desde 360 px.

## 5. Datos

Se añaden a `schema.prisma` **tal cual** están en `sh2do-model.json`:

- **`plans`:** `id`, `created_by_user_id`, `title` (VARCHAR 200), `description` (TEXT), `notes` (TEXT), `location_text` (VARCHAR 255), `start_local_date` (DATE), `start_local_time` (TIME), `timezone` (VARCHAR 64), `starts_at_utc`, `status` (enum `active|cancelled`, por defecto `active`), `cancelled_at`, `created_at`, `updated_at`. Índices `idx_plans_creator` e `idx_plans_schedule (starts_at_utc, status)`. FK a `users` con `RESTRICT` (como el modelo).
- **`plan_participants`:** `id`, `plan_id`, `user_id`, `rsvp_status` (enum `going|not_going`), `responded_at`, `created_at`. Única `uq_plan_user (plan_id, user_id)`, índice `idx_participant_user_status`. FK `plan_id` con `CASCADE` y `user_id` con `RESTRICT` (como el modelo).
- **Enums de Prisma:** `PlanStatus` y `RsvpStatus`.
- **Migración nueva:** `add_plans`.

**Sin desviaciones del modelo**: `sh2do-model.json` no se modifica. Las FK pendientes hacia estas tablas (`reminder_settings.plan_participant_id`, `scheduled_reminders.plan_participant_id`, `notifications.plan_id`) **no se añaden aquí**: las añaden STD-25 y STD-26, que son las primeras en escribir esas columnas. Solo se actualizan los comentarios de `schema.prisma` que dicen "hasta que exista … (STD-22)".

## 6. API

Contrato completo en `contracts/openapi.yaml`. Todas las rutas bajo `/api/v1` y con sesión.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `POST /plans` | Crea un plan | `201` `Plan` + `Location` | 400, 401, 403, 422 |
| `GET /plans/{planId}` | Consulta un plan propio | `200` `Plan` | 401, 404 |
| `PATCH /plans/{planId}` | Edita un plan propio | `200` `Plan` | 400, 401, 404, 409, 422 |
| `POST /plans/{planId}/cancel` | Cancela un plan propio | `200` `Plan` | 401, 404, 409 |

## 7. Dependencias

| Paquete | Workspace | Motivo |
|---|---|---|
| `@radix-ui/react-alert-dialog` | frontend (runtime) | Confirmación accesible de la cancelación (constitución §8: diálogos con Radix). **Aprobada por el responsable el 08-12-2026** |

Ninguna otra. El backend ya tiene Luxon.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend | Frontend |
|---|---|---|
| CA-01 Título, fecha y hora obligatorios; ubicación, descripción y notas opcionales | `201` con solo los obligatorios y con todos; `422` sin título / solo espacios / >200, sin fecha, sin hora, fecha 2026-02-30, hora 25:00, opcionales por encima del límite; opcional vacío → `null`; inicio en el pasado → `422 startTime`. Sin verificar → `403` | Validación de UX y `422` por campo; crear navega al detalle; `403` muestra el aviso de verificación |
| CA-02 Zona horaria del creador (D-06) | `timezone` = zona del perfil; `startsAt` correcto (zona con offset negativo). Editar tras cambiar la zona de perfil conserva la del plan | La fecha y hora se muestran en la zona del perfil; con zona distinta aparece la hora original |
| CA-03 El creador queda `voy` (D-10) | Tras crear existe una fila en `plan_participants` con `going` para el creador, en la misma transacción | — |
| CA-04 Solo el creador modifica o cancela | `GET`, `PATCH` y `cancel` de un plan ajeno → `404` sin cambios en la BD; id no numérico → `404`; sin sesión → `401` en las 4 rutas | Detalle y edición muestran "Este plan no existe" |
| CA-05 Un plan cancelado no recibe respuestas | `cancel` → `state = cancelled` y `cancelledAt`; `PATCH` y `cancel` sobre cancelado → `409 PLAN_CANCELLED`; prueba unitaria de `assertOpen` | Confirmar en el diálogo cancela; un plan cancelado no muestra "Editar" ni "Cancelar plan" |
| CA-06 Un plan pasado es de solo lectura (D-11) | Con el reloj adelantado: `state = finished`; `PATCH` y `cancel` → `409 PLAN_FINISHED` | Un plan finalizado no muestra acciones; un `409` muestra el mensaje |

Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 0, orquestador:** instalar `@radix-ui/react-alert-dialog` en `frontend`.
2. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
3. **Fase 2:** prueba de humo a través del proxy de Vite.
4. **Fase 3:** `qa-reviewer`.
5. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-19 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (08-12-2026)

Veredicto: **aprobado con observaciones** (0 mayores y 5 menores).

| Hallazgo | Decisión |
|---|---|
| M2 La indicación de la zona del plan en la edición no estaba enlazada a Fecha y Hora | Corregido: `PlanForm` añade el párrafo de la zona (`plan-timezone-hint`) al `aria-describedby` de Fecha y Hora, junto al error si lo hay. Con prueba en `EditPlanPage.test.tsx` |
| M1 Carrera entre editar y cancelar (escritura sin condición de estado) | Aceptado sin cambios por el responsable. Revisar antes de STD-26, que emitirá avisos de cambio y cancelación |
| M3 Ref en línea que pone el foco tras cancelar | Aceptado sin cambios por el responsable |
| M4 Fecha extrema (año 9999) podría dar `500` en vez de `422` (también en pendientes) | Aceptado sin cambios por el responsable |
| M5 Rama defensiva inalcanzable en `plans.service.ts` | Aceptado sin cambios por el responsable |
