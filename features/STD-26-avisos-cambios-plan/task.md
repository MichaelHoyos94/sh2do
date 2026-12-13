# STD-26 — Recibir avisos de cambios o cancelación · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1 — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Esquema:** enum `PlanChangeEventType`, modelo `PlanChangeEvent` y FK de `notifications.plan_id` y `plan_change_event_id`; migración `add_plan_change_events`; quitar comentarios "hasta STD-26" (R-08). | — | — |
| - [x] **T-B02** | **Detección y registro:** `updatePlan` calcula los cambios reales de fecha, hora y ubicación; `createChangeEvent` en `update` y `cancel`, dentro de su transacción (R-01, R-03). | T-B01 | CA-01 |
| - [x] **T-B03** | **Destinatarios:** `goingUserIds` en `participation` y `getRecipients` en `users`; se excluye al autor (R-02). | — | CA-02 |
| - [x] **T-B04** | **Avisos:** `notifyPlanChange` (notificación y envío por destinatario, sin mirar la preferencia) y `enqueueEmails` tras el commit (R-04, R-05, R-07). | T-B02, T-B03 | CA-02, CA-03 |
| - [x] **T-B05** | **Correo:** plantilla `plan-change`, `getPlanChangeEmail`, `buildMail` en el procesador sin la regla de 2 h, y reconciliación de los dos kinds (R-05, R-06). | T-B04 | CA-03 |
| - [x] **T-B06** | **Pruebas** (`test/plan-change-notifications.test.ts`) según plan §8; sin regresiones. **Verificación:** `lint`, `typecheck` y `test:coverage` en Docker; migración aplicada en desarrollo; worker reiniciado. | T-B05 | Todos |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Actualizar la nota del contrato de STD-18 (`plan_updated` y `plan_cancelled` llegan con STD-26) y regenerar `std-18.ts` con `npm run gen:api -w frontend`; `lint`, `typecheck` y pruebas del frontend.
- [x] **T-I02** Prueba de humo por el proxy de Vite: invitado `going` con los correos de recordatorio desactivados y otro `no voy`. Cambiar solo el título no avisa. Cambiar hora y ubicación da un aviso en la campana del `going` y un correo en Mailpit con antes, después y "Ver plan"; nada al `no voy` ni al creador. Cancelar da notificación y correo "Plan cancelado". *(12-12: OK por el proxy de Vite con Mailpit real. Invitado en Tokio con los correos de recordatorio desactivados: 3 avisos (hora + ubicación, ubicación quitada, cancelación) con el texto en su zona y 3 correos `accepted` con antes, después y "Ver plan". Cambiar título/descripción o guardar los mismos valores: 0 eventos. Nada al `no voy` ni al creador.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(12-12: aprobado con observaciones, 1 mayor (M1, documental) y 7 menores: m1–m7.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-26 a **Done** o a **Returned**. *(Aprobado por el responsable el 12-12-2026; se corrigieron M1, m1, m2, m3, m4 y m7.)*
- [x] **T-V02** Commit en `feature/STD-26-avisos-cambios-plan` y pull request hacia `main`.
