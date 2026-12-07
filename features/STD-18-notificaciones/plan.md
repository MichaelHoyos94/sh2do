# STD-18 — Consultar y marcar notificaciones como leídas · Plan de implementación

> **Spec:** STD-18 en Jira (épica STD-4), refinada el 06-12-2026 · **Backlog:** US-015
> **Depende de:** STD-6 (sesión), STD-16 (tabla `notifications` y despachador que crea los avisos), STD-17 (rueda dentada en el encabezado).
> **Estado del plan:** aprobado el 06-12-2026.

---

## 1. Objetivo

Que el usuario vea sus notificaciones internas desde una **campanita** junto a la rueda dentada, sepa cuántas tiene sin leer (número en un círculo rojo) y las marque como leídas, una a una o todas a la vez. Solo ve y modifica las suyas (RN-PRO-1).

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| `GET /notifications`, `GET /notifications/unread-count`, `PUT /notifications/{id}/read`, `POST /notifications/read-all` | Cambios de esquema: `notifications.read_at` ya existe (STD-16) |
| Campanita con conteo en el encabezado y bandeja desplegable con scroll | Volver a marcar como no leída, eliminar o archivar |
| Componente `ui/popover.tsx` (shadcn sobre `@radix-ui/react-popover`) | Navegar al pendiente desde el aviso |
| Empty states de la bandeja | Tiempo real (websockets, push): se refresca periódicamente |
| | Generar avisos de planes (STD-26) |

> **Ajuste a la spec:** `product.md` (STD-18) pide "marcar **una o todas** como leídas"; la spec original solo decía "marcarlas". Se añadió CA-04 en Jira para alinearla con `product.md`, que manda.

## 3. Decisiones del refinamiento

También están en la sección "Refinamiento" de STD-18 en Jira.

| # | Decisión |
|---|---|
| R-01 | **API** bajo `/api/v1/notifications`, todo con `requireAuth`; correo verificado **no** requerido. Listado por cursor de la más reciente a la más antigua (`createdAt` desc, `id` desc), `limit` 1–100 con **20 por defecto** (tamaño de la bandeja). |
| R-02 | **Marcar una:** `PUT /notifications/{id}/read`, sin cuerpo, responde `200` con la notificación. Idempotente: si ya estaba leída conserva su `readAt` original. Ajena, inexistente o id no entero positivo → `404` "Esta notificación no existe.". |
| R-03 | **Marcar todas:** `POST /notifications/read-all`, sin cuerpo, `204`. Un solo `updateMany` sobre las propias con `readAt` nulo, con `readAt = clock.now()`. Las que lleguen después quedan no leídas. |
| R-04 | **Conteo:** `GET /notifications/unread-count` → `{ count }`. Endpoint aparte para que la campanita no cargue la bandeja. |
| R-05 | **Cursor** = `id` de la última notificación de la página. Se busca **por id y dueño**; si no es propia → `422` en `cursor` "El cursor no es válido." (mismo criterio que etiquetas). Keyset explícito sobre `(createdAt, id)`, no el `cursor` de Prisma. |
| R-06 | **Módulo `notifications`** (ya existe por STD-16): se añaden `routes`, `controller` y `schemas`, y métodos al repositorio y al servicio. El servicio usa `clock.now()` (reloj inyectable para pruebas). |
| R-07 | **Campanita** a la izquierda de la rueda dentada: botón de 44 × 44 px con icono SVG en línea (`aria-hidden`) y foco visible. Nombre accesible "Notificaciones" o "Notificaciones, N sin leer". Si hay no leídas, un círculo rojo (`bg-destructive`, texto blanco) con el número; más de 99 → "99+". El círculo es `aria-hidden` (el número ya va en el nombre accesible). |
| R-08 | **Refresco del conteo:** cada 60 s (`refetchInterval`), al volver a la pestaña y al abrir la bandeja. Marcar una o todas invalida conteo y bandeja. |
| R-09 | **Bandeja:** `Popover` de Radix anclado a la campanita (Esc y clic fuera la cierran, el foco vuelve a la campanita). Ancho `min(22rem, 100vw − 2rem)`, alto máximo `min(28rem, 70vh)` con scroll interno. Cabecera "Notificaciones" y botón "Marcar todas como leídas" (solo si hay no leídas). La lista se carga al abrir (`useInfiniteQuery`), con "Cargar más" al final si hay `nextCursor`. |
| R-10 | **Cada aviso:** título, cuerpo y fecha de creación en la zona del perfil (`formatInstant`). Las no leídas se resaltan (fondo `muted`, punto de color, título en negrita) e incluyen el texto oculto "No leída"; tienen un botón "Marcar como leída" con nombre accesible "Marcar como leída: {título}". Abrir la bandeja **no** marca nada. |
| R-11 | **Empty states:** sin notificaciones → "No tienes notificaciones."; con notificaciones pero ninguna sin leer → mensaje "Estás al día." arriba de la lista (spec: "empty state si no hay notificaciones no leídas"). Cargando → "Cargando…"; error → alerta "No se pudieron cargar tus notificaciones." con "Reintentar". Si falla marcar → alerta "No se pudo marcar como leída. Inténtalo de nuevo.". |

## 4. Diseño

### 4.1 Backend

| Archivo | Contenido |
|---|---|
| `notifications/notifications.schemas.ts` (nuevo) | `listNotificationsQuerySchema` (`cursor`, `limit` def. 20), `notificationIdParamSchema`, `NotificationDto` y `toNotificationDto` |
| `notifications/notifications.repository.ts` | `list(userId, after, take)`, `findOwned(id, userId)`, `countUnread(userId)`, `markRead(id, now)` (solo si `readAt` es nulo), `markAllRead(userId, now)` |
| `notifications/notifications.service.ts` | `list`, `unreadCount`, `markRead` (404 si no es propia), `markAllRead`. No cambia el despachador |
| `notifications/notifications.controller.ts` (nuevo) | `listNotifications`, `getUnreadCount`, `markNotificationRead`, `markAllNotificationsRead` |
| `notifications/notifications.routes.ts` (nuevo) | Rutas de R-01 a R-04; `read-all` y `unread-count` antes de `/:notificationId` |
| `api/app.ts` | `app.use('/api/v1/notifications', notificationsRoutes)` |

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` | Dependencia `@radix-ui/react-popover` (aprobada e instalada, §7); `gen:api` genera `src/api/generated/std-18.ts` |
| `api/types.ts` | Exporta `Notification`, `NotificationPage`, `UnreadCount` |
| `components/ui/popover.tsx` (nuevo) | Popover de shadcn sobre Radix, con tokens del proyecto |
| `features/notifications/notificationsApi.ts` (nuevo) | `listNotifications(cursor)`, `getUnreadCount()`, `markRead(id)`, `markAllRead()` |
| `features/notifications/useNotifications.ts` (nuevo) | `useUnreadCount()` (`['notifications', 'unread-count']`, R-08), `useNotificationList(enabled)` (`['notifications', 'list']`), `useMarkRead()`, `useMarkAllRead()` (invalidan `['notifications']`) |
| `features/notifications/NotificationsBell.tsx` (nuevo) | Campanita, círculo con conteo y bandeja (R-07, R-09 a R-11) |
| `app/AppLayout.tsx` | `<NotificationsBell />` antes de la rueda dentada |

- **Accesibilidad:** botón con `aria-haspopup`/`aria-expanded` (Radix), nombre accesible con el conteo, foco visible, Esc cierra y devuelve el foco; la lista es `<ul>` con título de sección; los errores con `role="alert"`; contraste del círculo rojo (#b42318 sobre blanco) ≥ 4.5:1. A 360 px la bandeja no se sale de la pantalla.
- **Textos:** "Notificaciones", "Notificaciones, N sin leer", "Marcar todas como leídas", "Marcar como leída", "No leída", "No tienes notificaciones.", "Estás al día.", "Cargar más", "Cargando…", "No se pudieron cargar tus notificaciones.", "Reintentar", "No se pudo marcar como leída. Inténtalo de nuevo.".

## 5. Datos

**Sin cambios de esquema ni migración.** `notifications` ya tiene `user_id`, `read_at`, `created_at` y el índice `idx_notifications_inbox (user_id, read_at, created_at)`, que sirve al conteo de no leídas y al "marcar todas". Para el listado, con el volumen del MVP (≤ 100 usuarios) basta el filtro por `user_id` del mismo índice; no se añade otro.

## 6. API

El contrato está en `contracts/openapi.yaml`. Va bajo `/api/v1` y requiere sesión.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /notifications` | Mis notificaciones, más reciente primero | `200` `NotificationPage` | 401, 422 |
| `GET /notifications/unread-count` | Conteo de no leídas | `200` `UnreadCount` | 401 |
| `PUT /notifications/{id}/read` | Marcar una como leída | `200` `Notification` | 401, 404 |
| `POST /notifications/read-all` | Marcar todas como leídas | `204` | 401 |

Sin códigos de error nuevos.

## 7. Dependencias

- **Frontend:** `@radix-ui/react-popover` (runtime), aprobada por el responsable el 06-12-2026 e instalada (`^1.3.2`). La constitución (§8) pide usar Radix en lugar de reimplementar menús y desplegables; es de la misma familia que `@radix-ui/react-label` y `@radix-ui/react-switch`, ya instaladas. Sin ella habría que reimplementar a mano el cierre con Esc y clic fuera y la gestión del foco.
- **Backend:** ninguna.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend (`test/notifications.test.ts`) | Frontend (`NotificationsBell.test.tsx`) |
|---|---|---|
| CA-01 Más reciente primero | Tres avisos con `createdAt` distintos → orden descendente; paginación con `limit=2` y `nextCursor` sin repetir ni saltar; mismo `createdAt` desempata por `id` | La bandeja muestra los avisos en el orden recibido; "Cargar más" pide la página siguiente |
| CA-02 Leído / no leído | `readAt` nulo o con fecha en el DTO | Las no leídas tienen "No leída" y su botón; las leídas no |
| CA-03 Conteo | `unread-count` cuenta solo las propias no leídas; baja al marcar | Círculo con el número, "99+" con más de 99, sin círculo con 0; nombre accesible con el conteo |
| CA-04 Marcar una o todas | `PUT …/read` → `200` con `readAt`; repetir conserva el `readAt` original; `read-all` → `204` y conteo 0 sin tocar el `readAt` de las ya leídas | "Marcar como leída" y "Marcar todas como leídas" llaman a la API y refrescan conteo y lista; error → alerta |
| CA-05 Solo las propias | Listado y conteo no incluyen las de otro usuario; `PUT` sobre una ajena → `404` y no cambia; `read-all` no toca las ajenas; cursor ajeno → `422`; id no válido → `404`; sin sesión → `401` en las 4 rutas | — (lo garantiza el servidor) |
| R-11 Empty states | — | "No tienes notificaciones." sin avisos; "Estás al día." sin no leídas; "Cargando…"; error con "Reintentar" |
| Validación | `limit` fuera de 1–100 o no numérico → `422` | — |

La cobertura sigue con el umbral del 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 0 (orquestador):** instalar `@radix-ui/react-popover` en `frontend` (hecho).
2. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
3. **Fase 2, integración:** prueba de humo a través del proxy de Vite.
4. **Fase 3:** `qa-reviewer`.
5. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-18 pasa a **Done** y se abre la **pull request** hacia `main`.

## 10. Resultado de la revisión de QA (06-12-2026)

Veredicto: **aprobado con observaciones**. Sin bloqueantes; CA-01 a CA-05 y R-01 a R-06 cubiertos por pruebas; contrato y tipos generados coinciden. Tras las correcciones: backend 280 pruebas (98,38 % de líneas), frontend 180 pruebas (99,49 % de líneas); lint, typecheck y build sin errores.

| Hallazgo | Decisión |
|---|---|
| H-1 (mayor) La alerta de error al marcar se quedaba pegada tras un éxito posterior de la otra acción | **Corregido:** cada acción resetea el error de la otra, y abrir o cerrar la bandeja resetea ambas (prueba nueva) |
| H-2 La bandeja (`role="dialog"`) no tenía nombre accesible | **Corregido:** el título usa `PopoverTitle` de Radix (`aria-labelledby`) |
| H-3 Foco perdido al cargar la última página con "Cargar más" | **Corregido:** el foco pasa al título de la bandeja |
| H-4 Sin prueba del refresco de 60 s | **Corregido:** prueba con temporizador simulado |
| H-5 Nombre y aserción débil en una prueba de la campanita | **Corregido** |
| H-6 El error de "Marcar todas" usa el texto singular de R-11 | Aceptado |
| H-7 `package-lock.json`: solo añade el árbol de `@radix-ui/react-popover` y reclasifica metadatos `dev`; el `node_modules` local arrastra `prisma@8.0.0-rc` previo a esta rama | Informativo; se menciona en la PR |
| H-8 Aviso de chunk > 500 kB en el build (preexistente) | Informativo; fuera de alcance |
