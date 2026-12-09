# STD-19 — Crear, editar y cancelar un plan · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 0 — Preparación (orquestador)

- [x] **T-00** Instalar `@radix-ui/react-alert-dialog` en `frontend` (plan §7, aprobada por el responsable). *(08-12: `^1.2.4`, plan aprobado.)*

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Prisma:** modelos `Plan` (`plans`) y `PlanParticipant` (`plan_participants`), enums `PlanStatus` y `RsvpStatus`, índices, única `uq_plan_user` y FK del modelo (plan §5). Actualizar los comentarios "hasta que exista…". Migración `add_plans`. | — | — |
| - [x] **T-B02** | **Errores** `PLAN_CANCELLED` y `PLAN_FINISHED` (409) en `shared/http/problem.ts`. | — | CA-05, CA-06 |
| - [x] **T-B03** | **Módulo `participation`:** `participation.repository.ts` y `participationService.addCreator(planId, userId, now, tx)`. | T-B01 | CA-03 |
| - [x] **T-B04** | **`plans.repository.ts`:** crear (con `tx`), buscar por `id` + `created_by_user_id`, actualizar. | T-B01 | — |
| - [x] **T-B05** | **`plans.schemas.ts`:** Zod estricto (R-03, R-11), `toPlanDto(plan, now)` con `state` derivado (R-08). | T-B01 | CA-01 |
| - [x] **T-B06** | **`plans.service.ts`:** `create` (zona del perfil, inicio futuro, transacción con `addCreator`), `getOwned`, `update` (zona del plan, recálculo de `starts_at_utc`), `cancel` y `assertOpen` (R-09). Pruebas unitarias de `assertOpen`. | T-B02–T-B05 | CA-01–CA-06 |
| - [x] **T-B07** | **Controller y routes:** `POST /` con `requireVerifiedEmail`, `GET /:planId`, `PATCH /:planId`, `POST /:planId/cancel`; id validado antes que el body; montar en `/api/v1/plans`. | T-B06 | CA-04 |
| - [x] **T-B08** | **Pruebas de integración** (`test/plans.test.ts`) según el plan §8, con reloj controlado. Cobertura ≥ 80 %. | T-B07 | Todos |
| - [x] **T-B09** | **Verificación:** `lint`, `typecheck` y `test:coverage`; migración aplicada con `scripts/up.ps1`; prueba de humo con curl. | T-B08 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-19.ts`; `plansApi.ts` y `usePlans.ts`. | — | — |
| - [x] **T-F02** | `components/ui/alert-dialog.tsx` (shadcn sobre Radix) y `features/plans/format.ts` (fecha y hora en la zona del perfil, hora original si la zona difiere, etiqueta de estado). | T-00 | CA-02 |
| - [x] **T-F03** | **`PlanForm`:** campos de R-03, validación de UX, `422` por campo, `ErrorSummary`, `aria-live`; en edición indica la zona del plan. | T-F01 | CA-01 |
| - [x] **T-F04** | **`NewPlanPage` y `EditPlanPage`:** navegan al detalle al guardar; `403 EMAIL_NOT_VERIFIED` → aviso; `404` → "Este plan no existe"; `409` → mensaje. | T-F03 | CA-01, CA-04, CA-06 |
| - [x] **T-F05** | **`PlanDetailPage` y `CancelPlanDialog`:** datos, badge de estado, acciones solo con `state = active`, cancelación con confirmación. | T-F02 | CA-04, CA-05, CA-06 |
| - [x] **T-F06** | **Router y layout:** rutas de R-14 y enlace "Nuevo plan" en la cabecera; ajustar `router.test.tsx`. | T-F04, T-F05 | CA-04 |
| - [x] **T-F07** | **Pruebas** con Testing Library según el plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F03–T-F06 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: crear (con y sin opcionales), ver detalle, editar fecha y ubicación, cancelar; plan ajeno → "no existe"; usuario sin verificar → aviso. *(08-12: OK por el proxy de Vite: 201+Location, PATCH conserva zona, pasado → 422, ajeno → 404, sin verificar → 403, sin sesión → 401, cancelado → 409; creador `going` en `plan_participants`.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(08-12: aprobado con observaciones, 0 mayores y 5 menores: M1–M5.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-19 a **Done** o a **Returned**. *(Aprobado por el responsable el 08-12-2026; solo se corrigió M2.)*
- [x] **T-V02** Commit en `feature/STD-19-crear-editar-cancelar-plan` y pull request hacia `main`.
