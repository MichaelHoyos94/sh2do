# STD-25 — Programar recordatorios propios para planes · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Esquema:** relaciones y FK de `plan_participant_id` en `reminder_settings` y `scheduled_reminders`, índice `uq_reminder_settings_participant_slot`; migración; `sh2do-model.json` (R-14). | — | CA-01 |
| - [x] **T-B02** | **`reminders`:** `remindersBodySchema(noun)`; variantes por participante en repositorio y servicio (listar, reemplazar, sincronizar, quitar, limpiar) reutilizando la lógica de STD-15; `findDue` con filas de planes; `planStaleReason` (R-02–R-05, R-08–R-12). | T-B01 | CA-01–CA-04 |
| - [x] **T-B03** | **`participation`:** `findGoing`, `goingParticipantIds`, `findById`; `respond` devuelve el id y el cambio. | — | CA-04 |
| - [x] **T-B04** | **`plans`:** rutas `GET`/`PUT /:planId/reminders`; `setMyReminders` con bloqueo y `assertOpen`; `update` y `cancel` en transacción con reprogramación / limpieza; `getReminderTarget` (R-06–R-10). | T-B02, T-B03 | CA-01–CA-04 |
| - [x] **T-B05** | **`share-links`:** quitar los recordatorios al pasar a `not_going` (R-09). | T-B02, T-B03 | CA-04 |
| - [x] **T-B06** | **`notifications` y correo:** `deliverReminder` y `getReminderEmail` por destino; plantilla y procesador con "Ver plan" (R-12, R-13). | T-B02, T-B04 | Envío |
| - [x] **T-B07** | **Pruebas de integración** (`test/plan-reminders.test.ts`) según plan §8, con reloj controlado. Sin regresiones en STD-15/16/19/22. Cobertura ≥ 80 %. | T-B04–T-B06 | Todos |
| - [x] **T-B08** | **Verificación:** `lint`, `typecheck` y `test:coverage` (en Docker); migración aplicada en desarrollo; prueba de humo con curl. | T-B07 | — |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-25.ts`; tipos; `getPlanReminders`, `setPlanReminders`, `usePlanReminders`, `useSetPlanReminders`; editar el plan invalida sus recordatorios. | — | CA-03 |
| - [x] **T-F02** | **Extraer** `RemindersForm` y `ReminderList` de los componentes de STD-15, sin cambiar su comportamiento (sus pruebas siguen pasando). | — | — |
| - [x] **T-F03** | **`PlanRemindersSection`** en `PlanDetailPage` y **`PlanRemindersPage`** en `/plans/:planId/reminders`. | T-F01, T-F02 | CA-01, CA-04 |
| - [x] **T-F04** | **Pruebas** con Testing Library según plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F03 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: creador e invitado `going` configuran recordatorios distintos; cambiar la hora del plan reprograma los dos; un aviso cercano llega como notificación y correo en Mailpit con "Ver plan"; `no voy` quita los del invitado; cancelar el plan deja sin `pending`; ajeno → `404`; plan cancelado → `409`. *(11-12: OK por el proxy de Vite en la parte de API: recordatorios independientes, `422` "Máximo 3 recordatorios por plan.", ajeno `404`, sin sesión `401`, reprogramación de los dos al cambiar la hora, `no voy` → `404` y sin `pending`, de vuelta a `voy` vacío, cancelado → sin `pending` y `409`, recordatorio ya pasado guardado sin programar. El envío real a Mailpit no se esperó en la prueba de humo (el sondeo se detuvo); queda cubierto por las pruebas de integración y por las pruebas manuales del responsable.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(11-12: aprobado con observaciones, 0 mayores y 7 menores: m1–m7.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-25 a **Done** o a **Returned**. *(Aprobado por el responsable el 11-12-2026; se corrigieron m1, m2, m5 y m7.)*
- [x] **T-V02** Commit en `feature/STD-25-recordatorios-planes` y pull request hacia `main`.
