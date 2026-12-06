# STD-17 — Configurar correos de recordatorios · Plan de implementación

> **Spec:** STD-17 en Jira (épica STD-4), refinada el 05-12-2026 · **Backlog:** US-014
> **Depende de:** STD-6 (sesión, módulo `users`), STD-16 (tabla `user_preferences` y despachador que ya la respeta).
> **Estado del plan:** aprobado el 05-12-2026.

---

## 1. Objetivo

Que el usuario active o desactive los **correos de recordatorio** desde una página "Notificaciones", con un switch que guarda al instante. La preferencia está activa por defecto, se persiste en `user_preferences` y solo afecta a esos correos (RN-REM-6): las notificaciones internas, los correos de la cuenta y los correos importantes de planes siguen llegando.

## 2. Alcance

| Incluido | Fuera de alcance |
|---|---|
| `GET` y `PATCH /users/me/preferences` | Cambiar el esquema: `user_preferences` ya existe (STD-16) |
| Icono de rueda dentada junto al nombre, que lleva a "Notificaciones" | Bandeja, campanita y conteo de no leídas (STD-18) |
| Página "Notificaciones" (`/settings/notifications`) con el switch, sin botón de guardar | Correos de cambios y cancelación de planes (STD-26): solo se deja la regla para que no lean esta preferencia |
| Componente `ui/switch.tsx` (shadcn sobre `@radix-ui/react-switch`) | Otras preferencias (perfil, zona horaria, contraseña) |

## 3. Decisiones del refinamiento

Están también en la sección "Refinamiento" de STD-17 en Jira.

| # | Decisión |
|---|---|
| R-01 | **API: `GET` y `PATCH /users/me/preferences`** con `{ emailRemindersEnabled: boolean }`. Es un recurso del usuario de la sesión ("me"): no hay ids ni `404`. `PATCH` es idempotente, exige el campo (único por ahora) y rechaza campos desconocidos (`z.strictObject`). Responde `200` con el estado guardado. |
| R-02 | **Activa por defecto sin escribir.** Sin fila en `user_preferences`, `GET` devuelve `true` y no crea nada (mismo criterio que STD-16 R-02). `PATCH` hace `upsert` por `user_id` (índice único `uq_user_preferences_user`), así dos peticiones simultáneas no crean filas duplicadas. |
| R-03 | **Solo afecta a los correos de recordatorio.** El único que lee la preferencia es el despachador de STD-16 (`usersService.getReminderRecipient`). No cambia nada en las notificaciones internas, ni en los correos de la cuenta (verificación, recuperación, contraseña cambiada). **Regla para STD-26:** los correos de cambios y cancelación de planes **no** deben consultar esta preferencia (RN-PLA-7); se anota en el contrato y en Jira. |
| R-04 | **Se evalúa al procesar el recordatorio.** Desactivarla afecta a los recordatorios que se procesen después; un correo de recordatorio ya creado (en cola o reintentándose) no se cancela. Volver a activarla no envía los correos de avisos ya procesados. |
| R-05 | **Sesión obligatoria, correo verificado no.** Sin sesión → `401`. Una cuenta sin verificar puede cambiarla (igual que el resto de sus pendientes). |
| R-06 | **Validación:** falta `emailRemindersEnabled` o no es booleano → `422` en `emailRemindersEnabled` "Indica si quieres recibir los recordatorios por correo."; un campo extra → `422` "Campo no permitido."; JSON mal formado → `400`. |
| R-07 | **Módulo `users`.** La preferencia es del usuario y `users.repository` ya lee `user_preferences`: se añaden ahí las rutas, el controlador, el servicio y el repositorio. No se crea un módulo nuevo. |
| R-08 | **Encabezado:** junto al nombre, un enlace con el icono de rueda dentada (SVG en línea, `aria-hidden`) a `/settings/notifications`. Nombre accesible "Configurar notificaciones" (no "Notificaciones", para no chocar con la campanita de STD-18), también como `title`. Área táctil de 44 × 44 px y foco visible. |
| R-09 | **Página "Notificaciones"** (`/settings/notifications`, título "Notificaciones"): una tarjeta "Correo" con el switch "Recibir recordatorios por correo" y el texto de ayuda "Aunque lo desactives, verás tus recordatorios en Sh2do y te seguirán llegando por correo los avisos importantes de tus planes (cambios y cancelaciones)." |
| R-10 | **Guardar al cambiar.** Al pulsar el switch se envía el `PATCH` con actualización optimista; mientras se guarda, el switch se deshabilita (evita peticiones cruzadas). Al terminar se anuncia "Preferencia guardada." en una región `aria-live="polite"`. Si falla, vuelve al valor anterior y muestra la alerta "No se pudo guardar tu preferencia. Inténtalo de nuevo.". Mientras carga, "Cargando…"; si falla la carga, una alerta con "Reintentar". |

## 4. Diseño

### 4.1 Backend

| Archivo | Contenido |
|---|---|
| `users/users.schemas.ts` | `updatePreferencesSchema` (`z.strictObject({ emailRemindersEnabled: z.boolean(...) })` con el mensaje de R-06) y el tipo `UserPreferencesDto` |
| `users/users.repository.ts` | `upsertEmailRemindersEnabled(userId, enabled)` (`upsert` por `userId`); se reutiliza `findEmailRemindersEnabled` |
| `users/users.service.ts` | `getPreferences(userId)` (sin fila → `true`, R-02) y `updatePreferences(userId, { emailRemindersEnabled })` |
| `users/users.controller.ts` | `getMyPreferences`, `updateMyPreferences` |
| `users/users.routes.ts` | `GET` y `PATCH /me/preferences` con `requireAuth` y `validateBody(updatePreferencesSchema)` |

### 4.2 Frontend

| Archivo | Contenido |
|---|---|
| `package.json` | Dependencia `@radix-ui/react-switch` (aprobada el 05-12-2026); `gen:api` genera `src/api/generated/std-17.ts` |
| `api/types.ts` | Exporta `UserPreferences` y `UpdateUserPreferencesRequest` |
| `components/ui/switch.tsx` (nuevo) | Switch de shadcn sobre Radix, con los tokens de color del proyecto y foco visible |
| `features/settings/preferencesApi.ts` (nuevo) | `getPreferences()`, `updatePreferences(body)` |
| `features/settings/usePreferences.ts` (nuevo) | `usePreferences()` con la clave `['users', 'me', 'preferences']`; `useUpdatePreferences()` con actualización optimista y reversión (R-10) |
| `features/settings/NotificationSettingsPage.tsx` (nuevo) | Página de R-09 y R-10 |
| `app/router.tsx` | Ruta `/settings/notifications` |
| `app/AppLayout.tsx` | Enlace con la rueda dentada junto al nombre (R-08) |

- **Accesibilidad:** el switch tiene `role="switch"` y `aria-checked` (Radix), su `Label` asociada por `id` y el texto de ayuda con `aria-describedby`; se maneja con teclado (Espacio). La confirmación se anuncia con `aria-live`, y el error con `role="alert"`. El enlace de la rueda tiene nombre accesible. Todo se apila a 360 px.
- **Textos:** "Configurar notificaciones", "Notificaciones", "Correo", "Recibir recordatorios por correo", el texto de ayuda de R-09, "Preferencia guardada.", "No se pudo guardar tu preferencia. Inténtalo de nuevo.", "Cargando…", "No se pudieron cargar tus preferencias.", "Reintentar".

## 5. Datos

**Sin cambios de esquema ni migración.** `user_preferences` (STD-16) ya tiene `user_id` único, `email_reminders_enabled` (def. 1), `created_at` y `updated_at`, fiel a `sh2do-model.json`.

## 6. API

El contrato está en `contracts/openapi.yaml`. Va bajo `/api/v1` y requiere sesión.

| Método y ruta | Resumen | Éxito | Errores |
|---|---|---|---|
| `GET /users/me/preferences` | Mis preferencias (por defecto `true`) | `200` `UserPreferences` | 401 |
| `PATCH /users/me/preferences` | Cambiar `emailRemindersEnabled` | `200` `UserPreferences` | 400, 401, 422 |

Sin códigos de error nuevos.

## 7. Dependencias

- **Frontend:** `@radix-ui/react-switch` (runtime), aprobada por el responsable el 05-12-2026. Misma familia que `@radix-ui/react-label`, ya instalada.
- **Backend:** ninguna.

## 8. Pruebas: qué prueba verifica cada criterio

| Criterio (Jira) | Backend (`test/users-preferences.test.ts`) | Frontend |
|---|---|---|
| CA-01 Activa por defecto | `GET` de un usuario nuevo → `true` y ninguna fila en `user_preferences` | Sin cambios guardados, el switch aparece activado |
| CA-02 Persistida | `PATCH false` → `200 false`; `GET` → `false`; `PATCH true` → `true`; repetir el mismo valor → `200` y una sola fila | Pulsar el switch envía `PATCH { emailRemindersEnabled: false }` sin botón de guardar y anuncia "Preferencia guardada." |
| CA-03 Desactivarla solo quita los correos de recordatorio | Con la preferencia en `false` vía API: el despachador crea la notificación interna y **no** crea correo `reminder`; un correo de cuenta (reenvío de verificación) sí se crea | El texto de ayuda explica lo que sigue llegando |
| CA-04 Validación y sesión | Sin el campo, no booleano o con un campo extra → `422` por campo; sin sesión → `401` en `GET` y `PATCH`; las preferencias de un usuario no cambian las de otro | Si el `PATCH` falla, el switch vuelve a su valor y se ve la alerta |
| CA-05 Acceso desde el encabezado | — | La rueda dentada "Configurar notificaciones" lleva a la página "Notificaciones" |

La cobertura sigue con el umbral del 80 % en los dos workspaces.

## 9. Orden de ejecución

1. **Fase 0 (orquestador):** instalar `@radix-ui/react-switch` en `frontend` (ya aprobada) y regenerar tipos tras añadir `std-17` a `gen:api` (lo hace el frontend en T-F01).
2. **Fase 1, en paralelo:** `backend-implementer` (T-B*) y `frontend-implementer` (T-F*), contra `contracts/openapi.yaml`.
3. **Fase 2, integración:** prueba de humo a través del proxy de Vite.
4. **Fase 3:** `qa-reviewer`.
5. **Fase 4:** tus pruebas manuales. Con tu aprobación, STD-17 pasa a **Done** y se abre la **pull request** hacia `main`.

## 10. Resultado de la revisión de QA (05-12-2026)

Veredicto: **aprobado con observaciones**. Sin bloqueantes; CA-01 a CA-05 cubiertos por pruebas; backend 255 pruebas (98,4 % de líneas), frontend 168 pruebas (99,46 % de líneas), lint, typecheck y build sin errores.

| Hallazgo | Decisión |
|---|---|
| M-1 El switch se deshabilita (`disabled`) mientras guarda y puede perder el foco del teclado | **Corregido:** el switch usa `aria-disabled` e ignora cambios mientras guarda; conserva el foco (prueba ajustada) |
| m-1 Contraste bajo del pulgar del switch desactivado (`ring-border`) | **Corregido:** el pulgar usa `ring-input` (#6f6d8a) |
| m-2 `package-lock.json` elimina el árbol de `prisma@8.0.0-rc` (dependencia par opcional no declarada) | Aceptado; se menciona en la PR |
| m-3 Dos primeros `PATCH` simultáneos pueden dar `500` por P2002 (el `upsert` de Prisma en MySQL no es atómico) | **Corregido:** `updatePreferences` reintenta una vez ante P2002 (prueba nueva) |
| m-4 `TaskForm.test.tsx` superó una vez el timeout de 5 s por carga (preexistente) | Aceptado; fuera de alcance |
