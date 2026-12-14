# Tickets — API de mesa de soporte con clasificación por IA

Backend NestJS + TypeORM + PostgreSQL (Supabase) que recibe solicitudes de soporte en texto libre, las clasifica con Gemini (o con reglas locales cuando no hay credenciales) y gestiona el flujo completo: cuentas, tickets, respuestas y ejecución por lotes.

## Ejecutar

```
npm install
cp .env.example .env
npm run start:dev
```

La API queda en `http://localhost:3003/api` (o como la configures en la varible den entorno). Las tablas se sincronizan solas la primera vez (solo en desarrollo). En `sql/` quedan los DDL equivalentes para crear el esquema a mano en Supabase.

## Variables de entorno

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto de la API (3003) |
| `DB_HOST` / `DB_PORT` / `DB_USERNAME` / `DB_PASSWORD` / `DB_NAME` | Conexión PostgreSQL (pooler de Supabase, puerto 6543) |
| `JWT_SECRET` | Firma de los access tokens |
| `JWT_TTL_ACCESS` | Vida del access token (15m) |
| `JWT_TTL_REFRESH_DIAS` | Vida de la sesión en días (7) |
| `GEMINI_API_KEY` | Llave del modelo en vivo; si falta, corre el modo local |
| `GEMINI_MODEL` | Primer modelo de la cadena (gemini-3.8-flash) |
| `GEMINI_MODELOS` | Cadena propia separada por comas; se prueba primero y la de 2026 queda de respaldo |
| `TICKETS_PATH` | Ruta del archivo del lote (tickets.json) |
| `FRONTEND_URL` | Origen permitido por CORS, separado por comas |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | Cuenta administradora inicial |

## Cómo clasifica

1. Texto vacío o de puros espacios: se resuelve antes de llamar al modelo (`precheck`).
2. Sin `GEMINI_API_KEY`: reglas locales por palabras clave, con las mismas validaciones (`local`).
3. Con llave: Gemini con salida forzada a JSON por esquema. La llave viaja en el header de  `x-goog-api-key`.

Cualquier salida fuera de dominio (categoría o prioridad inexistente, revisión no booleana, motivo vacío) se trata como fallo: el ticket sale `otro` / `normal` / revisión `true` (`error_ia`) y la calificación sigue.

## Rotación de modelos

La cadena por defecto usa modelos: `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-2.5-flash-lite`.

- Cuota agotada (429) o Google saturado (503): el modelo se pausa 2 minutos y se pasa al siguiente.
- Demora de más de 30 segundos: pausa y siguiente.
- Modelo retirado (404): se cancela la petición automaticamente.


## Endpoints

| Método y ruta | Qué hace |
| --- | --- |
| `POST /api/auth/registro` | Crear cuenta |
| `POST /api/auth/login` | Iniciar sesión (access + refresh) |
| `POST /api/auth/refresh` | Renovar la sesión (rota el hash) |
| `POST /api/auth/logout` | Revocar la sesión |
| `GET /api/auth/perfil` | Datos del usuario autenticado |
| `GET /api/usuarios` | Listar usuarios (admin) |
| `PATCH /api/usuarios/:id/activo` | Activar / desactivar (admin) |
| `PATCH /api/usuarios/:id/rol` | Cambiar rol (admin) |
| `POST /api/tickets` | Crear ticket con su clasificación |
| `GET /api/tickets/mios` | Tickets del cliente autenticado |
| `GET /api/tickets/estadisticas` | Números para la consola (admin) |
| `GET /api/tickets` | Cola completa con filtros (admin) |
| `GET /api/tickets/:id` | Detalle con hilo y clasificaciones |
| `PATCH /api/tickets/:id` | Cambiar estado / atención (admin) |
| `POST /api/tickets/:id/cerrar` | Cerrar ticket |
| `POST /api/tickets/:id/respuestas` | Responder en el hilo |
| `POST /api/clasificador/analizar` | Clasificar un texto suelto (admin) |
| `POST /api/clasificador/lote` | Procesar `tickets.json` del servidor |
| `POST /api/clasificador/lote/archivo` | Carga masiva: `.json` o `.xlsx` hasta 2 MB |
| `GET /api/clasificador/lote/ultimo` | Última ejecución guardada |

## Errores

El filtro de excepciones traduce todo a frases para personas ("Algo salió inesperado. Intenta de nuevo en unos momentos."). El detalle técnico se queda en la consola del back

## Pruebas

```
npm test
```

Pruebas exigidas por el ejercicio:

1. Solicitud clara con categoría y prioridad esperadas.
2. Solicitud ambigua que queda en revisión.
3. Texto vacío o con espacios resuelto antes del clasificador.
4. Respuesta inválida o fallo del clasificador sin perder el resto del lote.

## Archivos de prueba

```
node scripts/generar-pruebas.js
```

Crea `lote-pruebas.json` y `lote-pruebas.xlsx` (12 casos) para probar la carga masiva. `node scripts/generar-tareas.js` genera el Excel de tareas en el escritorio.
