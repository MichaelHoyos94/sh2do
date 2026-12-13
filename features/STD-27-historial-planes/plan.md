# STD-27 — Consultar el historial de planes · Plan de implementación

> **Spec:** STD-27 en Jira (épica STD-5), refinada el 12-12-2026 · **Backlog:** US-021
> **Depende de:** STD-19 (planes, `planState`), STD-22 (respuestas; ya rechaza responder a un plan cerrado), STD-23 (`Mis planes`: pertenencia por `going`, paginación por *keyset*, detalle visible para el creador y los `going` en cualquier estado).
> **Estado del plan:** aprobado el 12-12-2026.

---

## 1. Objetivo

Que el creador de un plan y quienes tenían `voy` consulten los planes que ya pasaron o se cancelaron, del más reciente al más antiguo, y abran su detalle en solo lectura.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| `GET /plans/history`, paginado por cursor | Filtros del historial (por rol o estado) |
| Página "Historial" (`/plans/history`) enlazada desde `Mis planes` | Borrar o archivar planes del historial |
| Prueba de trazabilidad de "no admite confirmaciones después de la hora" | Cambios en el detalle, en responder o en el enlace: ya son de solo lectura |

## 3. Decisiones del refinamiento

| # | Decisión |
|---|---|
| R-01 | **Qué entra:** planes con `status = cancelled` (aunque su fecha no haya llegado) **o** con `startsAtUtc <= now` (D-11). Es exactamente `planState ≠ active`. Es el complemento de `Mis planes` (activos y futuros): un plan está en una lista o en la otra, nunca en las dos. |
| R-02 | **Quién lo ve:** un plan es mío si tengo una participación `going` (el creador siempre la tiene, D-10). No hace falta historial de respuestas. Después de la hora o de la cancelación la respuesta ya no se puede cambiar (RN-PLA-6, `assertOpen` en `respond`), así que el `going` actual es el que había entonces. Con `not_going` no aparece (D-09). Los ids salen de `participationService.goingPlanIds` (STD-23). |
| R-03 | **Orden y paginación:** `startsAtUtc` **descendente** y `id` descendente como desempate. Primero salen los cancelados con fecha futura y después los pasados, del más reciente al más antiguo. Cursor por *keyset* sobre `(startsAtUtc, id)`; el cursor es el id del último plan y debe ser uno de mis planes `going`, si no → `422` en `cursor` (igual que STD-23). `limit` 1–100, por defecto 20. Sin parámetro `role` (los filtros están fuera de alcance). |
| R-04 | **Elemento:** `MyPlanItem` de STD-23 más `state` (`cancelled` \| `finished`): `{ id, title, startDate, startTime, timezone, startsAt, locationText, isCreator, state }`. |
| R-05 | **Solo lectura, ya implementado:** <br>· el detalle (`GET /plans/{id}`) responde al creador y a los `going` en cualquier estado (STD-23); <br>· editar, cancelar y responder un plan cerrado dan `409` (STD-19, STD-22); <br>· el detalle y la vista por enlace no ofrecen esas acciones si el plan no está activo. <br>STD-27 no cambia nada de eso. El criterio "no admiten confirmaciones después de la hora prevista" se verifica con una prueba en el archivo de la feature. |
| R-06 | **Interfaz:** <br>· `Mis planes` gana un enlace "Historial" junto a "Nuevo plan". <br>· `PlanHistoryPage` en `/plans/history`: título "Historial de planes", enlace "Volver a Mis planes", lista con "Ver más" (mismo patrón que `PlansPage`). <br>· Cada elemento lleva: el título (enlace al detalle), la fecha y hora en la zona de quien mira (`formatPlanStart`), la ubicación, la insignia de estado ("Cancelado" o "Finalizado", reutilizando `STATE_LABELS` y `STATE_VARIANT`) y la insignia de rol ("Organizaste" o "Confirmaste"). <br>· Vacío: "Aún no tienes planes en el historial." |
| R-07 | **Caché:** la clave `['plans', 'list', 'history']` cuelga de `['plans', 'list']`, así que cancelar o editar un plan, que ya invalidan ese prefijo, refrescan también el historial. |

## 4. Diseño

### 4.1 Backend

| Archivo | Cambio |
|---|---|
| `modules/plans/plans.schemas.ts` | `listPlanHistoryQuerySchema` (`cursor`, `limit`; reutiliza las piezas de `listMyPlansQuerySchema`) y `toPlanHistoryItemDto(plan, isCreator, now)` = `toMyPlanItemDto` + `state` |
| `modules/plans/plans.repository.ts` | `listHistory({ ids, now, after?, take })`: `id IN ids AND (status = cancelled OR startsAtUtc <= now)`, keyset descendente: `startsAtUtc < after.startsAtUtc OR (startsAtUtc = after.startsAtUtc AND id < after.id)` |
| `modules/plans/plans.service.ts` | `listHistory(userId, query)`: misma validación del cursor que `listMine` (extraer un helper común si queda más corto) |
| `modules/plans/plans.controller.ts`, `plans.routes.ts` | `GET /plans/history` con `requireAuth` y `validateQuery`, declarada **antes** de `/:planId` |

### 4.2 Frontend

| Archivo | Cambio |
|---|---|
| `package.json` (`gen:api`) + `src/api/generated/std-27.ts` | Tipos del contrato; `PlanHistoryItem` y `PlanHistoryPage` en `api/types.ts` |
| `features/plans/plansApi.ts`, `usePlans.ts` | `listPlanHistory(cursor)` y `usePlanHistory()` (`useInfiniteQuery`, clave `['plans', 'list', 'history']`) |
| `features/plans/PlanHistoryPage.tsx` (nuevo) | Página de R-06 |
| `features/plans/PlansPage.tsx` | Enlace "Historial" |
| `app/router.tsx` | Ruta `/plans/history` |

## 5. Datos

Sin cambios de esquema. El filtro usa `id IN (…)` sobre la clave primaria y ordena en memoria del motor; con el volumen del MVP (≤ 100 usuarios activos) no hace falta un índice nuevo.

## 6. API

`GET /api/v1/plans/history?cursor=&limit=` → `200 { items: PlanHistoryItem[], nextCursor }`. Errores `401` y `422` (`cursor` o `limit`). Contrato: `contracts/openapi.yaml`.

## 7. Dependencias

Sin dependencias nuevas.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio | Backend (`test/plan-history.test.ts`) | Frontend (`PlanHistoryPage.test.tsx`, `PlansPage.test.tsx`) |
|---|---|---|
| **CA-01:** planes pasados y cancelados, consultables por el creador y por quienes tenían `voy` | <br>· Entran un plan pasado y uno cancelado con fecha futura, con `state` correcto; un activo futuro no entra (y sigue en `GET /plans`). <br>· El creador y el invitado `going` lo ven, con su `isCreator`. <br>· El `not_going` y un ajeno no lo ven. <br>· Orden descendente y dos páginas con cursor. <br>· Cursor ajeno o inválido y `limit` fuera de rango → `422`. Sin sesión → `401`. <br>· El invitado `going` abre el detalle de un plan del historial aunque el enlace esté revocado. | <br>· La lista muestra título, fecha en la zona del usuario, ubicación, "Cancelado" o "Finalizado" y "Organizaste" o "Confirmaste". <br>· El título enlaza al detalle. <br>· "Ver más" carga la página siguiente. <br>· Vacío y error de carga. <br>· `Mis planes` enlaza a "Historial". |
| **CA-02:** no admiten confirmaciones después de la hora prevista | Responder `voy` o `no voy` por el enlace a un plan del historial → `409 PLAN_FINISHED` / `PLAN_CANCELLED`, y la lista no cambia. Ya lo prueba `rsvp.test.ts` (CA-03 de STD-22); aquí se repite en una sola prueba, para que el criterio de STD-27 tenga la suya. | Ya cubierto: `RsvpSection.test.tsx` no ofrece responder con el plan `finished`. |

Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. `backend-implementer` (T-B01–T-B03) y `frontend-implementer` (T-F01–T-F03), en paralelo contra el contrato.
2. Orquestador: prueba de humo por el proxy de Vite (T-I01).
3. `qa-reviewer` (T-Q01).
4. Tus pruebas manuales, Done, commit y PR (T-V01, T-V02).

## 10. Ajustes tras la revisión de QA (12-12-2026)

Veredicto: **aprobado con observaciones** (0 mayores y 7 menores).

| Hallazgo | Decisión |
|---|---|
| m1 El bloque "Ver más" (con su `aria-disabled` para conservar el foco) estaba copiado en `PlanHistoryPage`, `PlansPage` y `AttendeesSection` | Corregido en las dos páginas de planes: componente común `components/LoadMoreButton.tsx`. `AttendeesSection` queda igual (fuera del alcance); la tarjeta de plan no se extrae |
| m4 La prueba del historial no detectaba campos de más en el elemento | Corregido: se comprueban las claves exactas del elemento (`additionalProperties: false`) |
| m7 El contrato no decía que un parámetro de query desconocido da `422` | Corregido en el contrato de STD-27 y `std-27.ts` regenerado |
| m2 Sin prueba de empates de `startsAtUtc` en el *keyset* | Aceptado sin cambios por el responsable (la lógica es correcta, revisada por QA) |
| m3 Sin prueba del instante exacto `startsAtUtc = now` | Aceptado sin cambios por el responsable |
| m5 Las insignias "Finalizado" y "Confirmaste" se ven iguales | Aceptado sin cambios por el responsable (el texto las distingue) |
| m6 Sin prueba del estado "Cargando historial…" | Aceptado sin cambios por el responsable (mismo patrón que `Mis planes`) |
