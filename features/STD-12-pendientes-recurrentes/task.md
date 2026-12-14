# STD-12 — Crear pendientes recurrentes · Tareas

> Derivadas de `plan.md`. Las tareas completadas las marca el orquestador según el reporte de cada agente.
> **Leyenda:** `[ ]` pendiente · `[x]` hecha · **Dep.** = tareas de las que depende.

## Fase 1A — Backend (`backend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-B01** | **Prisma:** modelo `RecurrenceRule` (`recurrence_rules`), enum `RecurrenceFrequency`, índice `idx_rules_task_dates`, FK `task_id` (`CASCADE`) y FK de `task_occurrences.recurrence_rule_id` (`SET NULL`) (plan R-10, §5). Migración `add_recurrence_rules`. | — | CA-01 |
| - [x] **T-B02** | **Módulo `recurrence`:** esquemas, repositorio y servicio. Cálculo puro de fechas diaria, semanal y mensual con ancla y fin exclusivo (R-03). `createRule` y `listOpenRules`. | T-B01 | CA-01, CA-02, CA-03 |
| - [x] **T-B03** | **Alta:** `createTaskSchema` con `recurrence`; validaciones de R-01 y R-02; regla y ocurrencias hasta el horizonte en una transacción (R-04); `createOccurrences` con `skipDuplicates`. | T-B02 | CA-01, CA-02 |
| - [x] **T-B04** | **Lectura y acciones:** <br>· `toTaskDto` con la ocurrencia actual y `recurrence` (R-06); <br>· `include` de ocurrencias y fallback a la última; <br>· filtro `status` de R-07; <br>· `409 TASK_IS_RECURRING` en `PATCH`, `PUT status` y `PUT reminders`, y `[]` en `GET reminders` (R-08). | T-B03 | CA-01, CA-02 |
| - [x] **T-B05** | **Worker:** cola `recurrences`, `scheduleRecurrenceExtension` (id fijo, cada hora), `recurrences.processor.ts`, `tasksService.extendRecurrences(now)` y ejecución al arrancar (R-05). | T-B03 | CA-02 |
| - [x] **T-B06** | **Pruebas** según plan §8 (`recurrence-dates`, `recurring-tasks`, `recurrences-worker`), con reloj controlado. Sin regresiones en `tasks*`, `reminders*` ni `reminder-dispatch`. **Verificación:** `lint`, `typecheck` y `test:coverage` en Docker. | T-B04, T-B05 | CA-01, CA-02, CA-03 |

## Fase 1B — Frontend (`frontend-implementer`)

| ID | Tarea | Dep. | Criterios |
|---|---|---|---|
| - [x] **T-F01** | Ampliar `gen:api` con `std-12.ts`; `Task`, `TaskRecurrence` y `RecurrenceFrequency` en `api/types.ts` desde `std-12`; `recurrence` en `taskValues` y `tasksApi`. | — | CA-01 |
| - [x] **T-F02** | `TaskForm` con `allowRecurrence`: grupo "Repetir", "Fecha de inicio" obligatoria, "Fecha de fin (opcional)", ayudas por frecuencia y errores por campo (R-12). `NewTaskPage` lo activa. | T-F01 | CA-01, CA-02, CA-03 |
| - [x] **T-F03** | `FREQUENCY_LABELS` y `formatRecurrence`; insignia en `TaskBadges`; detalle con "Próxima vez", "Repetición" y "Próximas fechas", sin "Editar", estado ni recordatorios en un recurrente (R-08, R-12). | T-F01 | CA-01, CA-02, CA-03 |
| - [x] **T-F04** | **Pruebas** con Testing Library según plan §8. Cobertura ≥ 80 %. `lint`, `typecheck` y `build` sin errores. | T-F02, T-F03 | CA-01, CA-02, CA-03 |

## Fase 2 — Integración (orquestador)

- [x] **T-I01** Prueba de humo por el proxy de Vite: <br>· Crear una serie diaria con fin, una semanal sin fin y una mensual desde un día 31. <br>· Comprobar `nextDates`, el ajuste a fin de mes, que no hay ninguna ocurrencia en la fecha de fin, y las filas hasta el horizonte. <br>· `PATCH`, `PUT status` y `PUT reminders` → `409`. <br>· Inicio pasado → `422`. <br>· El worker programó `extend-recurrences`. <br>· Un pendiente simple sigue igual. <br>*(13-12: OK por el proxy de Vite, tras `up.ps1` sin migraciones pendientes. Mensual desde 31-ene-2027: `nextDates` 31-ene, 28-feb, 31-mar, 30-abr, 31-may; 6 filas hasta 30-jun (horizonte 30-jul excluido); `scheduled_at_utc` 14:00 Z para 09:00 Bogotá. Con fin 31-mar: solo 31-ene y 28-feb. Diaria hoy→+3: 3 filas, ninguna en la fecha de fin. Semanal sin fin: 26 filas, mismo día de la semana. `422` sin fecha, inicio pasado, fin ≤ inicio, frecuencia desconocida y `recurrence` en `PATCH`. `409 TASK_IS_RECURRING` en `PATCH`, `PUT status` y `PUT reminders` (`[]`); `GET reminders` → `items: []`. Ajeno → `404`; sin sesión → `401`. Filtro `status=pending` incluye simples y series. FKs `CASCADE` y `SET NULL` en MySQL; scheduler `extend-recurrences` en Redis; worker arrancó sin errores. La extensión con el reloj avanzado queda cubierta por `recurrences-worker.test.ts`.)*

## Fase 3 — QA (`qa-reviewer`)

- [x] **T-Q01** Revisión completa y veredicto. *(13-12: aprobado con observaciones, 1 mayor (M-01) y 8 menores: m-01–m-08.)*

## Fase 4 — Validación y entrega

- [x] **T-V01** Tus pruebas manuales y aprobación. Mover STD-12 a **Done** o a **Returned**. *(Aprobado por el responsable el 14-12-2026; se corrigieron M-01, m-01, m-03, m-04, m-06 y m-08.)*
- [x] **T-V02** Commit en `feature/STD-12-pendientes-recurrentes` y pull request hacia `main`.
