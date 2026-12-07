# STD-18 — Consultar y marcar notificaciones como leídas · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 0 — Preparación (orquestador)

- [x] **T-P01** Instalar `@radix-ui/react-popover` en el workspace `frontend` (tras tu aprobación, plan §7).

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Schemas y repositorio:** `listNotificationsQuerySchema`, `notificationIdParamSchema`, DTO; repositorio `list` (keyset `createdAt`/`id` desc), `findOwned`, `countUnread`, `markRead`, `markAllRead` (R-01 a R-05). | — | CA-01–CA-05 |
| - [x] **T-B02** | **Servicio, controlador y rutas** del módulo `notifications`; registro en `app.ts` con `requireAuth` (R-01 a R-04, R-06). | T-B01 | CA-01–CA-05 |
| - [x] **T-B03** | **Pruebas** según el plan (§8) en `test/notifications.test.ts`, con reloj controlado. Cobertura ≥ 80 %. | T-B02 | Todos |
| - [x] **T-B04** | **Verificación:** `lint`, `typecheck` y `test:coverage` sin errores; prueba de humo con curl. | T-B03 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-18.ts` y exportar `Notification`, `NotificationPage` y `UnreadCount` en `api/types.ts`. | — | — |
| - [x] **T-F02** | **`components/ui/popover.tsx`** (shadcn sobre Radix). | T-P01 | — |
| - [x] **T-F03** | **API y hooks:** `notificationsApi.ts`, `useNotifications.ts` (refresco de 60 s, infinite query, invalidación al marcar; R-08). | T-F01 | CA-01, CA-03, CA-04 |
| - [x] **T-F04** | **`NotificationsBell`**: campanita, círculo con conteo, bandeja con scroll, marcar una/todas, empty states (R-07, R-09 a R-11) y su inclusión en `AppLayout` antes de la rueda dentada. | T-F02, T-F03 | CA-01–CA-04 |
| - [x] **T-F05** | **Pruebas** con Testing Library según el plan (§8). Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F04 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo a través del proxy de Vite: con un recordatorio despachado, conteo `1`, listado con la notificación, `PUT …/read`, conteo `0`; `read-all` → `204`; `401` sin sesión y `404` sobre una ajena. *(06-12: OK a través del proxy de Vite con un recordatorio real del pendiente 78: conteo 1, listado con la notificación, `PUT` ajeno 404, `PUT` propio 200 con `readAt`, conteo 0, `read-all` 204, sin sesión 401; el otro usuario ve lista vacía y conteo 0.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(Aprobado con observaciones: 1 mayor y 4 menores corregidos, 1 menor aceptado y 2 informativos; sin bloqueantes.)*
