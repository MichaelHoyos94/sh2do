# STD-17 — Configurar correos de recordatorios · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 0 — Preparación (orquestador)

- [x] **T-P01** Instalar `@radix-ui/react-switch` en el workspace `frontend` (aprobada, plan §7).

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Módulo `users`:** `updatePreferencesSchema` y DTO (R-06); repositorio `upsertEmailRemindersEnabled` (R-02); servicio `getPreferences` y `updatePreferences`; controlador y rutas `GET`/`PATCH /me/preferences` con `requireAuth` (R-01, R-05, R-07). | — | CA-01, CA-02, CA-04 |
| - [x] **T-B02** | **Pruebas** según el plan (§8) en `test/users-preferences.test.ts`, incluida la de CA-03 con el despachador de STD-16 y un correo de cuenta. Cobertura ≥ 80 %. | T-B01 | Todos |
| - [x] **T-B03** | **Verificación:** `lint`, `typecheck` y `test:coverage` sin errores; prueba de humo con curl. | T-B02 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-17.ts` y exportar `UserPreferences` y `UpdateUserPreferencesRequest` en `api/types.ts`. | — | — |
| - [x] **T-F02** | **`components/ui/switch.tsx`** (shadcn sobre Radix) con foco visible. | T-P01 | — |
| - [x] **T-F03** | **API y hooks:** `preferencesApi.ts`, `usePreferences.ts` (clave `['users', 'me', 'preferences']`, optimista con reversión, R-10). | T-F01 | CA-02, CA-04 |
| - [x] **T-F04** | **`NotificationSettingsPage`** y su ruta `/settings/notifications` (R-09, R-10). | T-F02, T-F03 | CA-01–CA-04 |
| - [x] **T-F05** | **Rueda dentada** en el encabezado (R-08). | — | CA-05 |
| - [x] **T-F06** | **Pruebas** con Testing Library según el plan (§8). Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F04, T-F05 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo a través del proxy de Vite: `GET` por defecto (`true`), `PATCH false` y `GET` (`false`), `422` y `401`; con la preferencia en `false`, un recordatorio crea la notificación sin correo. *(05-12: OK a través del proxy de Vite; con la preferencia en `false`, el aviso del pendiente 46 quedó `sent` con 1 notificación y 0 correos.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(Aprobado con observaciones: 1 mayor condicionada a la prueba manual y 4 menores, sin bloqueantes.)*
