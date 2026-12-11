# STD-23 — Consultar Mis planes · Plan de implementación

> **Spec:** STD-23 en Jira (épica STD-5), refinada el 10-12-2026 · **Backlog:** US-020
> **Depende de:** STD-19 (`plans`, `plan_participants`, `PlanDetailPage`), STD-22 (respuestas `voy` / `no voy`), STD-20/21 (enlaces, solo para probar la revocación).
> **Estado del plan:** aprobado el 10-12-2026.

---

## 1. Objetivo

Que un usuario con sesión vea en **Mis planes** los planes próximos que organiza y aquellos a los que respondió `voy`, y que pueda abrir su detalle sin depender del enlace, de modo que revocarlo no le quite el acceso.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Página `/plans` "Mis planes" con chips **Todos / Organizo / Voy** | **Historial** de planes pasados y cancelados (STD-27, ver R-01) |
| `GET /plans`: mis planes activos, paginados por cursor | Cambiar la respuesta desde `Mis planes` (sigue siendo desde el enlace, STD-22) |
| Detalle `/plans/{id}` en solo lectura para quien tiene `voy` | Revocar y regenerar el enlace (STD-24) |
| Menú "Planes" en la cabecera en lugar de "Nuevo plan" | Recordatorios de planes (STD-25), nombre del organizador |

## 3. Decisiones del refinamiento

Copiadas en la sección "Refinamiento" de STD-23 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Mis planes = planes próximos.** Solo planes **activos** (no cancelados y con la hora aún por llegar). La spec menciona "el historial de planes finalizados", pero `product.md` define el historial ("planes cuya hora ya pasó o que fueron cancelados") como **STD-27**, con su propia fila en el backlog. Gana `product.md`. Confirmado por el responsable al aprobar el plan. |
| R-02 | **Pertenencia:** un plan es mío si tengo una participación `going` (el creador siempre la tiene, D-10). Con `not_going` no aparece (D-09). |
| R-03 | **Chips** (selección única, `aria-pressed`): **Todos** (`role=all`), **Organizo** (`created`: los creé yo), **Voy** (`attending`: de otros usuarios con `voy`). Cada elemento lleva además la insignia "Organizas" o "Vas". El chip activo se guarda en la URL (`?role=`) para conservarlo al volver del detalle. |
| R-04 | **Orden y paginación:** por `startsAt` ascendente (el más cercano primero) y `id` como desempate. Cursor por *keyset* sobre `(startsAtUtc, id)`; el cursor es el id del último plan, opaco para el cliente. `limit` 1–100, por defecto 20. Un cursor que no es uno de mis planes `going` → `422` en `cursor`. |
| R-05 | **Acceso sin enlace (RN-PLA-5):** `GET /plans/{id}` responde al creador **y** a quien tiene `going`, en cualquier estado del plan. No consulta `plan_share_links`, así que revocar el enlace no cambia nada. La respuesta añade `isCreator`. Editar, cancelar, el enlace y la lista de respuestas siguen siendo solo del creador (`404` para el asistente). |
| R-06 | **Autorización por usuario:** la lista solo incluye planes del usuario de la sesión. En el detalle, un plan ajeno o con `not_going` → `404` "Este plan no existe." (igual que inexistente). Basta con sesión: sin correo verificado no se puede tener `voy`. |
| R-07 | **Menú:** "Nuevo plan" de la cabecera pasa a ser **"Planes"** (`/plans`); la página tiene el botón "Nuevo plan". |
| R-08 | **`isCreator` en todas las respuestas `Plan`** (también crear, editar y cancelar, siempre `true` ahí), para que la caché del detalle no lo pierda al guardar. Se añade al esquema `Plan` del contrato de STD-19. |

## 4. Diseño

### 4.1 Backend

Se respeta la dirección de dependencias `plans → participation, users`. `plans` no lee `plan_participants`: pide a `participation` los ids.

**Rutas**

| Ruta | Cambio | Middleware |
|---|---|---|
| `GET /api/v1/plans` | **Nueva** | `requireAuth` (ya en el router), `validateQuery(listMyPlansQuerySchema)` |
| `GET /api/v1/plans/{planId}` | Autoriza creador **o** `going`; añade `isCreator` | sin cambios |

**Cambios por archivo**

| Archivo | Cambio |
|---|---|
| `modules/participation/participation.repository.ts` | `listPlanIdsByUser(userId, 'going')` (usa `idx_participant_user_status`) |
| `modules/participation/participation.service.ts` | `goingPlanIds(userId)`; `isGoing(planId, userId)` |
| `modules/plans/plans.schemas.ts` | `listMyPlansQuerySchema` (`role` `all \| created \| attending`, por defecto `all`; `cursor`; `limit` 1–100, por defecto 20, mismos mensajes que las otras listas); `toPlanDto(plan, now, isCreator)`; `toMyPlanItemDto` |
| `modules/plans/plans.repository.ts` | `listUpcoming({ ids, createdBy?, excludeCreatedBy?, now, after?, take })`: `id IN ids`, `status = active`, `startsAtUtc > now`, keyset `(startsAtUtc, id) > after`, orden `startsAtUtc, id` |
| `modules/plans/plans.service.ts` | `listMine(userId, query)`: `goingPlanIds` → validar cursor (debe estar en los ids) → `listUpcoming` con `take + 1` → `{ items, nextCursor }`. `getVisible(userId, planId)`: `findById` → creador, o `isGoing` → si no, `404`. `create`/`update`/`cancel` devuelven `isCreator: true` |
| `modules/plans/plans.controller.ts` / `plans.routes.ts` | `listMyPlans` en `GET /`; `getPlan` usa `getVisible` |

`MyPlanItem` = `{ id, title, startDate, startTime, timezone, startsAt, locationText, isCreator }`. Sin descripción ni notas en la lista.

**Nota de escala:** `goingPlanIds` trae todos los ids `going` del usuario y la consulta usa `IN (…)`. Es suficiente para el MVP (decenas o cientos por usuario) y evita que `plans` lea la tabla de otro módulo.

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) | Genera `src/api/generated/std-23.ts` y regenera `std-19.ts` (`Plan.isCreator`); tipos `MyPlanItem`, `MyPlansPage`, `MyPlansRole` en `api/types.ts` |
| `features/plans/plansApi.ts`, `usePlans.ts` | `listMyPlans(role, cursor)`; `useMyPlans(role)` con `useInfiniteQuery`, clave `['plans', 'list', role]`. Crear, editar, cancelar y responder (`useRespond`) invalidan `['plans', 'list']` |
| `features/plans/PlansPage.tsx` (nuevo) | Título "Mis planes"; botón "Nuevo plan"; grupo de chips "Mostrar" (Todos / Organizo / Voy, `aria-pressed`, valor en `?role=`); lista `ul` con título enlazado a `/plans/{id}`, fecha y hora en la zona del perfil (`formatPlanStart`), ubicación si hay e insignia "Organizas" / "Vas"; "Ver más" con `aria-disabled` mientras carga; vacíos: "No tienes planes próximos." (con enlace a crear), "No organizas planes próximos.", "No vas a planes de otras personas."; carga y error |
| `app/router.tsx` | Ruta `/plans` → `PlansPage` |
| `app/AppLayout.tsx` | "Nuevo plan" → "Planes" (`/plans`) |
| `features/plans/PlanDetailPage.tsx` | Si `!plan.isCreator`: sin "Editar", "Cancelar", `ShareLinkSection` ni `AttendeesSection`; muestra "Vas a este plan." |
| `features/plans/EditPlanPage.tsx` | Si `!plan.isCreator`: `PlanNotFound` (el `PATCH` respondería `404` de todos modos) |

**Accesibilidad:** chips como botones nativos con `aria-pressed` dentro de `role="group"` con etiqueta "Mostrar" (mismo patrón que `TaskFilterChips`), lista semántica, insignias con texto, foco visible, estados de carga con `role="status"` y errores con `role="alert"`, 360 px.

## 5. Datos

Sin cambios de esquema ni de `sh2do-model.json`. Se usan `idx_participant_user_status (user_id, rsvp_status)` e `idx_plans_schedule (starts_at_utc, status)`, ya existentes.

## 6. API

Contrato completo en `contracts/openapi.yaml`. El esquema `Plan` de `STD-19/contracts/openapi.yaml` gana `isCreator` (R-08).

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /plans?role=&cursor=&limit=` | Mis planes próximos | `200` `MyPlansPage` | 401, 422 |
| `GET /plans/{planId}` | Detalle para el creador o un asistente `going` | `200` `Plan` | 401, 404 |

## 7. Dependencias

Ninguna nueva.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend (`test/my-plans.test.ts`) | Frontend |
|---|---|---|
| CA-01 Incluye los planes propios y aquellos con `voy` | Aparecen el plan creado y el plan ajeno con `going` (con `isCreator` correcto); no aparecen `not_going`, cancelados ni pasados (reloj adelantado); `role=created` / `attending` filtran; orden por `startsAt`; claves exactas del elemento; paginación (`nextCursor`, segunda página sin repetir), `limit=101` → `422`, cursor ajeno → `422`, `role` inválido → `422` | `PlansPage`: lista con insignias "Organizas" / "Vas", fecha en la zona del perfil, chips con `aria-pressed` y `?role=`, vacíos por chip, "Ver más", carga y error; la cabecera enlaza a "Planes" |
| CA-02 Los asistentes confirmados siguen accediendo si se revoca el enlace | Con el enlace revocado (`revoked_at`), el asistente `going` sigue obteniendo `GET /plans/{id}` → `200` (`isCreator: false`) y el plan sigue en `GET /plans`; también con el plan cancelado o pasado (detalle) | `PlanDetailPage` del asistente: solo lectura, "Vas a este plan.", sin editar, cancelar, compartir ni respuestas |
| CA-03 Autorización por usuario | Sin sesión → `401` en las dos rutas; la lista de B no incluye planes de A; detalle ajeno → `404`; con `not_going` → `404`; el asistente recibe `404` en `PATCH`, `cancel`, `share-link` y `participants` | `EditPlanPage` con `isCreator: false` muestra "no existe" |

Cobertura ≥ 80 % en los dos workspaces. Se actualizan las pruebas existentes afectadas (`router.test.tsx` "Nuevo plan" → "Planes"; `toPlanDto` con `isCreator`).

## 9. Orden de ejecución

1. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
2. **Fase 2:** prueba de humo por el proxy de Vite.
3. **Fase 3:** `qa-reviewer`.
4. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-23 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (10-12-2026)

Veredicto: **aprobado con observaciones** (0 mayores y 9 menores).

| Hallazgo | Decisión |
|---|---|
| m8 "Vas a este plan." se mostraba también en planes cancelados o pasados | Corregido: con el plan activo dice "Vas a este plan."; cerrado, "Confirmaste tu asistencia.". Prueba nueva en `PlanDetailPage.test.tsx` |
| m9 La descripción del contrato de STD-19 decía que solo el creador accede | Corregido: nota que remite a STD-23 para el acceso del asistente `going` y `summary` de `GET /plans/{planId}` actualizado; `std-19.ts` regenerado |
| m1 Falta probar el acceso del asistente a un plan pasado | Aceptado sin cambios por el responsable |
| m2 Falta probar el desempate por `id` del keyset | Aceptado sin cambios por el responsable |
| m3 Los `422` de la lista no comprueban `field` ni `message` | Aceptado sin cambios por el responsable |
| m4 Falta probar `GET /share-link` con el asistente | Aceptado sin cambios por el responsable |
| m5 Esquemas de paginación duplicados entre `plans` y `participation` | Aceptado sin cambios: duplicado a propósito para no acoplar módulos |
| m6 "Cancelar" en "Nuevo plan" y "Este plan no existe" no llevan a Mis planes | Aceptado sin cambios por el responsable |
| m7 La lista no muestra la hora original del plan | Aceptado sin cambios por el responsable |
