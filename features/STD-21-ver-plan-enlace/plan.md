# STD-21 — Ver un plan desde el enlace sin cuenta · Plan de implementación

> **Spec:** STD-21 en Jira (épica STD-5), refinada el 09-12-2026 · **Backlog:** US-022
> **Depende de:** STD-19 (módulo `plans`, `planState`, `formatPlanStart`) y STD-20 (tabla `plan_share_links`, módulo `share-links`, URL `{APP_URL}/p/{token}`). Reutiliza `hashToken` y `consume` (límite de intentos) de STD-6.
> **Estado del plan:** aprobado el 09-12-2026.

---

## 1. Objetivo

Que cualquiera con un enlace vigente abra `/p/{token}` y vea el plan: sin sesión, solo los datos básicos de D-08; con sesión, también la descripción y las notas. Un enlace revocado o inexistente muestra que no está disponible. Nunca se exponen datos de los asistentes.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| Endpoint público de lectura por token, con sesión opcional | Confirmar o rechazar asistencia (STD-22) |
| Página pública `/p/{token}` | `Mis planes` y acceso de los asistentes sin enlace (STD-23) |
| Mensaje "no disponible" para enlaces revocados, inexistentes o inválidos | Revocar y regenerar (STD-24); aquí solo se respeta `revoked_at` |
| Invitación a iniciar sesión / verificar el correo para poder responder más adelante | Cambios de esquema |

## 3. Decisiones del refinamiento

Copiadas en la sección "Refinamiento" de STD-21 en Jira.

| # | Decisión |
|---|---|
| R-01 | **Página pública** `/p/{token}`, fuera de `RequireAuth`, con el marco de las páginas públicas (`AuthShell`). Funciona con y sin sesión. |
| R-02 | **Sin sesión (D-08):** título, fecha y hora (`startDate`, `startTime`, `timezone`, `startsAt`), ubicación y estado. `details: null`. |
| R-03 | **Con sesión** (cualquier usuario, verificado o no, sea o no participante): `details: { description, notes }`. Sin sesión, la página dice "Inicia sesión para ver la descripción y las notas." |
| R-04 | **Sin datos de personas:** la respuesta no incluye asistentes, conteos, creador ni ids internos (ni del plan ni del enlace). El DTO es una lista blanca. |
| R-05 | **No disponible:** enlace revocado, inexistente o con formato inválido → el mismo `404 NOT_FOUND` con "Este enlace no está disponible.". El formato (43 caracteres base64url) se valida antes de tocar la BD. |
| R-06 | **Responder (criterio 2):** no hay endpoint de respuesta en esta feature; STD-22 lo creará con `requireVerifiedEmail`. La página, si el plan está activo: sin sesión, "Para confirmar tu asistencia, inicia sesión o crea una cuenta." con enlaces a `/login` y `/register` con `?redirect=/p/{token}`; con sesión sin verificar, "Verifica tu correo para poder confirmar tu asistencia."; con sesión verificada, nada (STD-22 pondrá los botones). Cancelado o finalizado: sin invitación. |
| R-07 | **Zona horaria (D-06):** con sesión, la del perfil; sin sesión, la del navegador (`Intl.DateTimeFormat().resolvedOptions().timeZone`). Se reutiliza `formatPlanStart`, que añade la hora original si la zona difiere. |
| R-08 | **Sesión opcional en la API:** sin `Authorization` → anónimo. Con un Bearer inválido o vencido → `401`, para que el cliente renueve la sesión; si la renovación falla, el cliente pasa a anónimo y la página vuelve a pedir el plan sin token. |
| R-09 | **Límite de intentos** (constitución §7): `consume('rl:plan-link:{ip}', 30, 60)` — 30 consultas por minuto e IP, contadas antes de buscar el token (también las de tokens inválidos). Excedido → `429 TOO_MANY_REQUESTS` con `Retry-After`. |
| R-10 | **El token no se registra:** el serializador de `pino-http` en `app.ts` enmascara el segmento del token en `/api/v1/share-links/{token}` (`/api/v1/share-links/[redacted]`). |
| R-11 | **Sin caché:** la respuesta lleva `Cache-Control: no-store` (cambia con la sesión y deja de valer al revocar). |

## 4. Diseño

### 4.1 Backend

**Ruta:** `GET /api/v1/share-links/{token}` → `200 SharedPlan`. Se monta en `app.ts` como `app.use('/api/v1/share-links', publicShareLinksRoutes)` (router aparte del que cuelga de `/plans/:planId/share-link`).

| Archivo | Cambio |
|---|---|
| `modules/auth/optional-auth.middleware.ts` (nuevo) | `optionalAuth`: sin cabecera, sigue anónimo; con `Bearer` válido, `req.user`; con uno inválido, `401` (R-08). Reutiliza `verifyAccessToken` |
| `modules/share-links/share-links.routes.ts` | Exporta además `publicShareLinksRoutes`: `GET /:token` con `optionalAuth` |
| `modules/share-links/share-links.schemas.ts` (nuevo) | `shareTokenSchema` (`/^[A-Za-z0-9_-]{43}$/`) |
| `modules/share-links/share-links.controller.ts` | `getSharedPlan`: límite de intentos por `req.ip`, `Cache-Control: no-store`, `200` |
| `modules/share-links/share-links.service.ts` | `getSharedPlan(token, viewerId?)`: formato inválido → `404`; `findActiveByHash(hashToken(token))` → si no, `404`; `plansService.getSharedView(planId, { withDetails: viewerId != null })` |
| `modules/share-links/share-links.repository.ts` | `findActiveByHash(tokenHash)` (`revoked_at IS NULL`) |
| `modules/plans/plans.service.ts` + `plans.schemas.ts` | `getSharedView(planId, { withDetails })` y `toSharedPlanDto(plan, now, withDetails)`: lista blanca de R-02/R-03 con `state` de `planState` |
| `api/app.ts` | Montar la ruta pública y enmascarar el token en el serializador de logs (R-10) |

**Flujo:** `optionalAuth` → `consume` (429) → validar formato (404) → buscar hash vigente (404) → plan por id → DTO → `200` con `no-store`. "Ahora" con `clock.now()`.

Sin errores nuevos: `NOT_FOUND`, `UNAUTHENTICATED` y `TOO_MANY_REQUESTS` ya existen.

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` (`gen:api`) | Genera también `src/api/generated/std-21.ts`; `SharedPlan` en `api/types.ts` |
| `features/plans/plansApi.ts`, `usePlans.ts` | `getSharedPlan(token, authenticated)` → `request('GET', '/share-links/{token}', { auth })`. `useSharedPlan(token)`: espera a que `useAuth().status` deje de ser `loading`, clave `['shared-plan', token, status]` (al cambiar la sesión se vuelve a pedir), sin reintentos ante `404`/`429` |
| `features/plans/SharedPlanPage.tsx` (nuevo) | En `AuthShell` con el título del plan: badge de estado en texto, "Fecha y hora" (+ hora original), "Ubicación"; con `details`, "Descripción" y "Notas"; sin sesión, aviso de R-03. Invitación de R-06 según sesión/verificación y estado. Con sesión, enlace "Ir a Sh2do" (`/`) |
| `features/plans/SharedPlanUnavailable.tsx` (nuevo) | `404` → "Este enlace no está disponible" + "Puede que lo hayan revocado o que esté mal copiado." |
| `app/router.tsx` | `{ path: '/p/:token', element: <SharedPlanPage /> }` junto a `/verify-email`, fuera de las guardas |

Estados: cargando ("Cargando plan…" en `role="status"`), `404` → no disponible, `429` u otro error → `Alert` con `describeError`.

**Accesibilidad:** `main` y `h1` del `AuthShell`, lista de definición para los datos, estado en texto, mensajes con `role="status"`/`role="alert"`, enlaces nativos con foco visible, responsive desde 360 px.

## 5. Datos

Sin cambios de esquema ni de `sh2do-model.json`. Lectura por `plan_share_links.token_hash` (único) y `plans.id`.

## 6. API

Contrato completo en `contracts/openapi.yaml`.

| Método y ruta | Resumen | Sesión | Éxito | Errores |
|---|---|---|---|---|
| `GET /share-links/{token}` | Ver el plan de un enlace vigente | Opcional | `200` `SharedPlan` | 401 (Bearer inválido), 404, 429 |

## 7. Dependencias

Ninguna nueva.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend | Frontend |
|---|---|---|
| CA-01 Un enlace vigente muestra solo los datos básicos (D-08) | Sin sesión: `200` con **exactamente** las claves de R-02 y `details: null`; con sesión de un usuario ajeno (no verificado incluido): `details` con descripción y notas; plan cancelado y plan pasado (reloj adelantado) → `state` correcto | Sin sesión: título, fecha y hora, ubicación y estado, sin descripción ni notas y con el aviso de R-03; con sesión: descripción y notas; hora en la zona del perfil / navegador con la hora original |
| CA-02 No permite responder sin cuenta verificada | — (no hay endpoint de respuesta; STD-22) | Sin sesión: invitación con enlaces a login y registro con `redirect=/p/{token}`; sin verificar: aviso de verificación; plan cancelado: sin invitación; nunca hay controles de respuesta |
| CA-03 No expone datos de los asistentes | La respuesta (con y sin sesión) no contiene ids, creador ni participantes (comprobación de claves exactas) | — |
| CA-04 Un enlace revocado o inexistente muestra que no está disponible | Revocado, inexistente y mal formado → el mismo `404` | `404` → "Este enlace no está disponible" |
| Seguridad (R-08 a R-11) | Bearer inválido → `401`; 31.ª consulta en un minuto → `429`; `Cache-Control: no-store`; el serializador de logs enmascara el token (prueba unitaria) | Con sesión que no se puede renovar, la página vuelve a pedir el plan como anónima |

Cobertura ≥ 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
2. **Fase 2:** prueba de humo por el proxy de Vite.
3. **Fase 3:** `qa-reviewer`.
4. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-21 pasa a **Done** y se abre la pull request hacia `main`.

## 10. Ajustes tras la revisión de QA (09-12-2026)

Veredicto: **aprobado con observaciones** (0 mayores y 6 menores).

| Hallazgo | Decisión |
|---|---|
| M1 El token quedaba en los logs con variantes de la ruta (`/api/v1/Share-Links/…`, barras repetidas), que Express enruta igual | Corregido: `maskShareToken` no distingue mayúsculas y acepta barras repetidas. Casos añadidos a la prueba unitaria |
| M2 El cambio a `req.originalUrl` en el serializador no tenía efecto y su comentario era engañoso | Corregido: el serializador vuelve a `req.url` (pino-http ya entrega la ruta completa) con el enmascarado, y el comentario lo explica |
| M3 Un plan inexistente tras un enlace vigente respondería "Este plan no existe." (inalcanzable hoy) | Corregido: `plansService.getSharedView` devuelve `null` y `share-links` responde su 404 uniforme |
| M4 El nombre de la prueba de R-08 prometía un Bearer vencido | Corregido: renombrada a "an invalid Bearer answers 401" |
| M5 El límite de intentos usa `req.ip` sin `trust proxy`: detrás de un proxy todos comparten el cupo | Aceptado sin cambios por el responsable; revisar en EN-006 (patrón previo de `auth`) |
| M6 Validación del token en el servicio y límite en el controller | Aceptado: decisión del plan (R-05, R-09) |
