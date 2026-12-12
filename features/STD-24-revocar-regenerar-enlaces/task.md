# STD-24 — Revocar y regenerar enlaces · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Repositorio:** `shareLinksRepository.revokeActive(tx, planId, now)`. | — | CA-02 |
| - [x] **T-B02** | **Servicio:** `revoke(userId, planId)` y `regenerate(userId, planId)` en transacción con `requireOwned(…, tx)` como primera lectura; `assertOpen` solo en `regenerate`; helper privado compartido con `create` (R-01–R-05). | T-B01 | CA-01–CA-03 |
| - [x] **T-B03** | **Rutas y controlador:** `DELETE /` → `204`; `POST /regenerate` → `201`. | T-B02 | CA-01 |
| - [x] **T-B04** | **Pruebas de integración** (`test/share-links-revoke.test.ts`) según plan §8, incluida la concurrencia de dos `regenerate` y la conservación de respuestas y `Mis planes`. Cobertura ≥ 80 %. | T-B03 | Todos |
| - [x] **T-B05** | **Verificación:** `lint`, `typecheck` y `test:coverage` (en Docker); prueba de humo con curl. | T-B04 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-24.ts`; `revokeShareLink`, `regenerateShareLink`; `useRevokeShareLink`, `useRegenerateShareLink`. | — | — |
| - [x] **T-F02** | **`ShareLinkDialog`** (confirmación) y estados nuevos de **`ShareLinkSection`** (plan §4.2, textos de R-07). | T-F01 | CA-02–CA-04 |
| - [x] **T-F03** | **Pruebas** con Testing Library según plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: el creador genera, un invitado responde `voy`; regenerar → URL distinta, token viejo `404`, nuevo `200`; revocar → `404` en la vista y en `rsvp`; el invitado sigue en `Mis planes` y su respuesta en la lista del creador; asistente y ajeno → `404`; regenerar un plan cancelado → `409`, revocarlo → `204`. *(11-12: OK por el proxy de Vite. Regenerar → `201` con token distinto; token viejo → `404` en la vista y en `rsvp`, nuevo → `200`; un solo enlace vigente en la BD; asistente, ajeno e id no numérico → `404`, sin sesión → `401`, sin afectar el enlace; revocar → `204` sin cuerpo, luego vista y `rsvp` → `404` y estado `null`; revocar otra vez → `204`; el asistente sigue en `Mis planes` y su detalle `200`; lista de respuestas idéntica antes y después; plan cancelado: regenerar → `409 PLAN_CANCELLED`, revocar → `204` y 0 enlaces vigentes.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(11-12: aprobado con observaciones, 1 mayor (M1) y 6 menores: m1–m6.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-24 a **Done** o a **Returned**. *(Aprobado por el responsable el 11-12-2026; se corrigieron M1 y m2.)*
- [x] **T-V02** Commit en `feature/STD-24-revocar-regenerar-enlaces` y pull request hacia `main`.
