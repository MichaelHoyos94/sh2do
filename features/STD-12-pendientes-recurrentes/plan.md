# STD-12 — Crear pendientes recurrentes · Plan de implementación

> **Spec:** STD-12 en Jira (épica STD-3), refinada el 13-12-2026 · **Backlog:** US-004
> **Depende de:** STD-8 (pendientes y `task_occurrences`), STD-11 (prioridad, etiquetas y filtros), STD-15/STD-16 (recordatorios y worker, solo para no romperlos).
> **Estado del plan:** aprobado el 13-12-2026.

---

## 1. Objetivo

Que el usuario cree un pendiente que se repite cada día, cada semana o cada mes, con una fecha de inicio obligatoria y una fecha de fin opcional, y vea sus próximas fechas calculadas según D-02, D-03 y D-04.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| `POST /tasks` acepta `recurrence` (frecuencia y fin opcional) | Convertir un pendiente simple en recurrente, o al revés |
| Tabla `recurrence_rules` y FK de `task_occurrences.recurrence_rule_id` | Estado e historial por ocurrencia (**STD-13**) |
| Cálculo de fechas: diaria, semanal (D-03), mensual con día 31 (D-04), fin exclusivo (D-02) | Editar "solo esta" o "esta y las futuras" (**STD-14**) |
| Materializar las ocurrencias por horizonte, y extenderlo desde el worker | Recordatorios de una serie (plantilla de RN-REM-1): ver R-09 |
| El `Task` de la API incluye `recurrence` y la ocurrencia actual | Otras frecuencias (cada N días, días concretos de la semana…) |
| Formulario de alta con "Repetir"; insignia en la lista; repetición y próximas fechas en el detalle | |
| Editar, cambiar estado y poner recordatorios a un recurrente responden `409` | |

## 3. Decisiones del refinamiento

| # | Decisión |
|---|---|
| R-01 | **Cómo se crea.** `POST /tasks` acepta `recurrence: { frequency, endsBefore? }`. Si falta o es `null`, el pendiente es simple, como hasta ahora. Con `recurrence`: <br>· `scheduledDate` es la **fecha de inicio** y es obligatoria (`422` en `scheduledDate`: "Una serie necesita fecha de inicio."). <br>· `scheduledTime` es opcional y es la hora de todas las ocurrencias. <br>· `PATCH` no acepta `recurrence` (`422`, `strictObject`): editar una serie es de STD-14. |
| R-02 | **Validación de fechas** (en el servicio, con la zona del usuario): <br>· La fecha de inicio no puede ser anterior a hoy → `422` en `scheduledDate`: "La fecha de inicio no puede ser anterior a hoy." <br>· `endsBefore` es posterior a la fecha de inicio → si no, `422` en `recurrence.endsBefore`: "La fecha de fin debe ser posterior a la de inicio." <br>Así toda serie nace con al menos una ocurrencia y no aparecen de golpe decenas de ocurrencias vencidas. Los pendientes simples siguen admitiendo fechas pasadas. |
| R-03 | **Calendario** (función pura en el módulo `recurrence`; fechas locales, sin zona). La ocurrencia *n* (n ≥ 1) cae en: <br>· **diaria:** inicio + (n−1) días; <br>· **semanal:** inicio + 7·(n−1) días, siempre el mismo día de la semana que el inicio (D-03); <br>· **mensual:** el mes inicio + (n−1), en el día `min(anchor_day_of_month, días del mes)`. El ancla es el día de la fecha de inicio y nunca cambia: 31-ene → 28-feb (29 en bisiesto) → 31-mar → 30-abr → 31-may (D-04). <br>Se generan solo las fechas `< endsBefore` (fin exclusivo, D-02). |
| R-04 | **Materialización por horizonte** (nota del modelo: "Materializar por horizonte; conservar estado pasado"). <br>· Cada ocurrencia es una fila de `task_occurrences`: `recurrence_rule_id`, `sequence_no = n` (estable; el 0 sigue siendo solo de los simples), `original_date = scheduled_date`, `scheduled_time = time_of_day`, `timezone` de la regla y `scheduled_at_utc` (con `toUtcInstant`, que ya resuelve los cambios de horario). <br>· **Horizonte:** se materializan las fechas anteriores a `max(inicio, hoy) + 180 días` (unas 180 filas por serie diaria, 26 semanales y 6 mensuales). <br>· Al crear, la regla y sus ocurrencias se escriben en **una transacción** con el pendiente. <br>· La inserción es idempotente: `createMany` con `skipDuplicates` sobre `uq_task_occ_sequence`. |
| R-05 | **Extender el horizonte (worker).** Una cola nueva, `recurrences`, con un *job scheduler* de id fijo (`extend-recurrences`) **cada hora**. El worker también lo ejecuta al arrancar (reconciliación, EN-002). <br>· Recorre las reglas abiertas: `ends_before` nulo o posterior a hoy. <br>· Materializa desde la última `sequence_no` + 1 hasta el horizonte. <br>· Todo se recalcula desde MySQL, así que perder un job no pierde nada. Sin esto, una serie sin fin se acabaría a los 180 días. |
| R-06 | **Respuesta de la API.** `Task` gana `recurrence`: `null` en los simples, o `{ frequency, startsOn, endsBefore, nextDates }` en los recurrentes. <br>· `nextDates` son hasta 5 fechas desde hoy, incluida la actual. <br>· En un recurrente, `scheduledDate`, `scheduledTime` y `status` son los de la **ocurrencia actual**: la primera con fecha igual o posterior a hoy (en la zona del usuario). Si la serie ya terminó, la última. <br>· Así la lista y el detalle muestran la "próxima vez" sin cambiar el significado de esos campos en los simples. |
| R-07 | **Lista y filtros.** El orden (por creación, descendente) y la paginación no cambian. El filtro `status` pasa de "la ocurrencia 0 tiene ese estado" a "alguna ocurrencia tiene ese estado". En los simples es lo mismo. En STD-12 todas las ocurrencias de una serie están `pending`, así que es exacto; STD-13 lo afinará cuando las ocurrencias cambien de estado. |
| R-08 | **Acciones no disponibles en un recurrente** (las añaden STD-13 y STD-14): `PATCH /tasks/{id}`, `PUT /tasks/{id}/status` y `PUT /tasks/{id}/reminders` responden `409 TASK_IS_RECURRING`, con el texto "Esta acción no está disponible para pendientes recurrentes.". <br>· `GET /tasks/{id}/reminders` responde `200` con la lista vacía. <br>· La interfaz no ofrece esas acciones en un recurrente. |
| R-09 | **Recordatorios de una serie: fuera de STD-12.** Necesitan su plantilla (RN-REM-1), programar avisos por cada ocurrencia materializada y extenderlos con el horizonte. Propongo incluirlos en **STD-13**, junto al estado por ocurrencia (completar una ocurrencia cancela sus avisos). STD-14 ya los da por existentes ("actualiza los avisos pendientes"). |
| R-10 | **Esquema fiel al modelo.** `recurrence_rules` con todas las columnas de `sh2do-model.json`. Los `*_override` se crean ya, sin uso hasta STD-14 (mismo criterio que STD-8). <br>· Enum `RecurrenceFrequency` (`daily`, `weekly`, `monthly`). <br>· `anchor_day_of_month` solo en las mensuales. <br>· `timezone` es la del usuario al crear (D-06). <br>· FKs del modelo: `recurrence_rules.task_id` → `tasks` (`CASCADE`) y `task_occurrences.recurrence_rule_id` → `recurrence_rules` (`SET NULL`, la que STD-8 dejó pendiente). <br>· `sh2do-model.json` no cambia. |
| R-11 | **Fronteras de módulo.** `recurrence` es dueño de `recurrence_rules` y del cálculo de fechas. `tasks` es dueño de `task_occurrences` y orquesta el alta: llama a `recurrenceService.createRule(tx, …)` y a `recurrenceService.datesUntil(rule, …)`. El proceso del worker llama a `tasksService.extendRecurrences(now)`. |
| R-12 | **Interfaz.** <br>· **Alta** (`NewTaskPage`; `TaskForm` con la prop `allowRecurrence`, que la edición no pasa): grupo de radios "Repetir" con "No se repite" (por defecto), "Cada día", "Cada semana" y "Cada mes", mismo patrón que "Prioridad". <br>· Con repetición: "Fecha" pasa a "Fecha de inicio", obligatoria y con `min` = hoy. Aparece "Fecha de fin (opcional)", con la ayuda "No se repite en esta fecha ni después. Si la dejas vacía, se repite sin fin." <br>· Ayuda según la frecuencia y la fecha: "Cada jueves." o "El día 31 de cada mes; en los meses más cortos, el último día." <br>· **Lista:** insignia "Cada día", "Cada semana" o "Cada mes" (en `TaskBadges`). La fecha mostrada es la de la ocurrencia actual. <br>· **Detalle** de un recurrente: <br>&nbsp;&nbsp;· "Fecha y hora" pasa a "Próxima vez". <br>&nbsp;&nbsp;· Fila "Repetición", p. ej. "Cada mes, el día 31 (o el último día del mes) · desde el 31 ene 2027 · sin fecha de fin". <br>&nbsp;&nbsp;· Fila "Próximas fechas" con `nextDates`. <br>&nbsp;&nbsp;· Sin "Editar", sin selector de estado y sin recordatorios (R-08). <br>· Los `422` de `recurrence.endsBefore` se muestran en su campo. |

## 4. Diseño

### 4.1 Backend

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` + migración `add_recurrence_rules` | Modelo `RecurrenceRule`, enum `RecurrenceFrequency`, relación y FK de `TaskOccurrence.recurrenceRuleId` (R-10) |
| `modules/recurrence/recurrence.schemas.ts` (nuevo) | `recurrenceInputSchema` (`frequency`, `endsBefore` con `LocalDate`), `RecurrenceDto` |
| `modules/recurrence/recurrence.repository.ts` (nuevo) | `create(tx, data)`, `findByTask(taskId)`, `listOpen(today)` |
| `modules/recurrence/recurrence.service.ts` (nuevo) | `occurrenceDate(rule, n)` y `datesUntil(rule, fromSeq, until)` (R-03, puras); `createRule`; `listOpenRules` |
| `modules/tasks/tasks.schemas.ts` | `createTaskSchema` acepta `recurrence`; `toTaskDto` usa la ocurrencia actual y añade `recurrence` (R-06) |
| `modules/tasks/tasks.repository.ts` | `include` de ocurrencias: `sequenceNo = 0` **o** `scheduledDate ≥ hoy`, ordenadas por `sequenceNo`, `take: 5`; `lastOccurrence(taskId)` para las series terminadas; `createOccurrences(tx, rows)` con `skipDuplicates`; `lastSequenceNo(taskId)`; filtro `status` sin `sequenceNo: 0` (R-07) |
| `modules/tasks/tasks.service.ts` | `create` con rama recurrente en transacción (R-01, R-02, R-04); `extendRecurrences(now)` (R-05); `assertNotRecurring` en `update`, `setStatus` y `setReminders`; `getReminders` devuelve `[]` en un recurrente (R-08) |
| `shared/http/problem.ts` | Código `TASK_IS_RECURRING` (`409`, "Pendiente recurrente") |
| `shared/queue/queues.ts` | `RECURRENCES_QUEUE` y `scheduleRecurrenceExtension(queue)` (*job scheduler* cada hora, id fijo) |
| `worker/recurrences.processor.ts` (nuevo) + `worker/index.ts` | Worker de la cola `recurrences` (concurrencia 1) que llama a `tasksService.extendRecurrences(clock.now())`; ejecución al arrancar con el mismo `try/catch` que los avisos |

### 4.2 Frontend

| Archivo | Cambio |
|---|---|
| `package.json` (`gen:api`) + `src/api/generated/std-12.ts` | Tipos del contrato; `Task`, `TaskRecurrence` y `RecurrenceFrequency` en `api/types.ts` pasan a salir de `std-12` |
| `features/tasks/taskValues.ts`, `tasksApi.ts` | `recurrence` en los valores y en el body de creación |
| `features/tasks/TaskForm.tsx` | Prop `allowRecurrence`; grupo "Repetir", "Fecha de inicio", "Fecha de fin" y ayudas de R-12 |
| `features/tasks/NewTaskPage.tsx` | Pasa `allowRecurrence` |
| `features/tasks/format.ts` | `FREQUENCY_LABELS` y `formatRecurrence(task)` |
| `features/tasks/TaskBadges.tsx` | Insignia de frecuencia |
| `features/tasks/TaskDetailPage.tsx` | Filas "Repetición" y "Próximas fechas"; oculta "Editar", el estado y los recordatorios en un recurrente |

## 5. Datos

**`recurrence_rules`** (como en el modelo): `id`, `task_id` (FK `tasks`, `CASCADE`), `frequency` ENUM(`daily`, `weekly`, `monthly`), `starts_on` DATE, `ends_before` DATE NULL, `anchor_day_of_month` TINYINT NULL, `time_of_day` TIME NULL, `timezone` VARCHAR(64), `title_override` VARCHAR(200) NULL, `description_override` TEXT NULL, `priority_override` ENUM NULL y `created_at`. Índice `idx_rules_task_dates (task_id, starts_on)`.

**`task_occurrences`:** solo se añade la FK `fk_task_occurrences_recurrence_rule_id` (`ON DELETE SET NULL`). `idx_occ_rule` y `uq_task_occ_sequence` ya existen.

Sin desviaciones del modelo.

## 6. API

Contrato: `contracts/openapi.yaml`. Su `Task` **sustituye** al de STD-11 en todas las respuestas.

| Ruta | Cambio |
|---|---|
| `POST /api/v1/tasks` | Acepta `recurrence`; nuevos `422` (R-01, R-02) |
| `GET /api/v1/tasks`, `GET /api/v1/tasks/{taskId}` | `Task` con `recurrence` y la ocurrencia actual (R-06); filtro `status` según R-07 |
| `PATCH /api/v1/tasks/{taskId}`, `PUT …/status`, `PUT …/reminders` | `409 TASK_IS_RECURRING` en un recurrente (R-08) |
| `GET /api/v1/tasks/{taskId}/reminders` | `200` con la lista vacía en un recurrente |

## 7. Dependencias

Sin dependencias nuevas. Luxon y BullMQ ya están instalados.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio | Backend | Frontend |
|---|---|---|
| **CA-01:** repetición diaria, semanal o mensual (D-03, D-04) | **Unitarias** (`test/recurrence-dates.test.ts`): <br>· La diaria da días seguidos. <br>· La semanal cae siempre en el día de la semana del inicio. <br>· La mensual cae en el día del inicio. <br>· `scheduled_at_utc` es correcto a ambos lados de un cambio de horario (`America/New_York`). <br>**Integración** (`test/recurring-tasks.test.ts`): <br>· `POST` con cada frecuencia → `201`, con `recurrence` y `nextDates` correctos. <br>· Las filas materializadas llegan justo hasta el horizonte. <br>· Un `frequency` desconocido → `422`. Sin sesión → `401`. <br>· `GET` de un recurrente ajeno → `404`. | `TaskForm`: <br>· Elegir "Cada semana" envía `recurrence`. <br>· La ayuda nombra el día de la semana. <br>· "No se repite" no envía `recurrence`. <br>· La edición no muestra "Repetir". <br>Lista: insignia de frecuencia. |
| **CA-02:** inicio obligatorio y fin opcional (D-02) | **Integración:** <br>· Sin `scheduledDate` → `422`. Inicio anterior a hoy → `422`. `endsBefore` ≤ inicio → `422` en `recurrence.endsBefore`. <br>· Con fin: no hay ninguna ocurrencia en la fecha de fin ni después. <br>· Sin fin: al avanzar el reloj, `extendRecurrences` materializa más; ejecutarlo dos veces no duplica nada. Una serie ya terminada no crece. <br>· `PATCH`, `PUT status` y `PUT reminders` → `409 TASK_IS_RECURRING`; `GET reminders` → `[]`. <br>· Un simple sigue igual (`recurrence: null`) y el filtro por estado lo sigue encontrando. | <br>· Con repetición, la fecha de inicio es obligatoria y aparece "Fecha de fin (opcional)". <br>· El `422` de `recurrence.endsBefore` se muestra en su campo. <br>· Detalle: "Repetición" con y sin fin, "Próximas fechas", y sin "Editar", estado ni recordatorios. |
| **CA-03:** el día 31 se ajusta al último día del mes y vuelve al 31 | **Unitarias:** 31-ene-2027 → 28-feb → 31-mar → 30-abr → 31-may; 31-ene-2028 → 29-feb (bisiesto); un inicio el 30 no pasa al 31. **Integración:** una serie mensual desde un día 31 materializa esas fechas. | Detalle: la ayuda mensual explica el ajuste ("en los meses más cortos, el último día"). |
| **Worker** (R-05) | `test/recurrences-worker.test.ts`: `scheduleRecurrenceExtension` usa un id fijo (no se duplica al reiniciar); el proceso extiende las series abiertas. | — |

Reloj controlado con `vi.spyOn(clock, 'now')`. Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. `backend-implementer` (T-B01–T-B06) y `frontend-implementer` (T-F01–T-F04), en paralelo contra el contrato.
2. Orquestador: prueba de humo por el proxy de Vite (T-I01).
3. `qa-reviewer` (T-Q01).
4. Tus pruebas manuales, Done, commit y PR (T-V01, T-V02).

## 10. Ajustes tras la revisión de QA (13-12-2026)

Veredicto: **aprobado con observaciones** (1 mayor y 8 menores).

| Hallazgo | Decisión |
|---|---|
| M-01 Una "Fecha de fin" incompleta se enviaba como vacía y creaba una serie sin fin | Corregido: error en el campo, como en "Fecha" |
| m-01 `/tasks/{id}/edit` y `/tasks/{id}/reminders` de una serie mostraban el formulario | Corregido: aviso "Esta acción no está disponible para pendientes recurrentes." con enlace al detalle |
| m-03 "Fecha de fin" sin `min` | Corregido: `min` = inicio + 1 día |
| m-04 Una serie terminada decía "Próxima vez" | Corregido: "Última vez" cuando no hay próximas fechas |
| m-06 El servicio pasaba el cliente Prisma al repositorio | Corregido: `createOccurrences` con `db` por defecto |
| m-08 Prueba del formulario lenta bajo carga | Corregido: más tiempo para esa prueba |
| m-02 El `min` de la fecha de inicio usa la zona del navegador | Aceptado sin cambios por el responsable (manda el servidor) |
| m-05 Consulta extra por serie terminada y extensión sin paginar | Aceptado sin cambios por el responsable (volumen del MVP) |
| m-07 Con repetición, hora y sin fecha, el `422` solo lista la hora | Aceptado sin cambios por el responsable (el formulario no lo produce) |
