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

Cualquier salida fuera de dominio (categoría o prioridad inexistente, revisión no booleana, motivo vacío) se trata como fallo, y hay dos salidas según el flujo:

- **Lote del reto** (`POST /api/clasificador/lote` y `lote/archivo`): contrato estricto del PDF — el ticket sale `otro` / `normal` / revisión `true` (`error_ia`) y el lote sigue.
- **Flujos de producción** (`POST /api/tickets` de un cliente y `POST /api/clasificador/analizar`): el motor local rescata la clasificación con el texto real, para que una cuota agotada no mande todo a revisión manual. La revisión queda como la dicte el motor local (claro → `false`, ambiguo → `true`) y el motivo aclara que el modelo vivo no respondió.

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
| `POST /api/tickets/:id/respuestas` | Responder en el hilo (respaldo REST del chat) |
| `POST /api/clasificador/analizar` | Clasificar un texto suelto (admin) |
| `POST /api/clasificador/lote` | Procesar `tickets.json` del servidor |
| `POST /api/clasificador/lote/archivo` | Carga masiva: `.json` o `.xlsx` hasta 2 MB |
| `GET /api/clasificador/lote/ultimo` | Última ejecución guardada |

## Chat en vivo (WebSocket)

La conversación de cada ticket corre sobre socket.io (namespace `/chat`), no sobre peticiones HTTP por mensaje. La sesión se verifica por JWT en el apretón de manos; entrar a la sala de un ticket exige las mismas reglas de acceso que el REST.

La velocidad está en el orden: al recibir un mensaje válido el gateway lo difunde a la sala como copia provisional al instante, mientras guarda la respuesta en PostgreSQL —que está en otra región y cuesta cientos de milisegundos por consulta—; la confirmación definitiva reemplaza la copia y, si el guardado falla, la copia se retira. La señal de "escribiendo" y los cambios de estado viajan por el mismo canal, y el front cae al endpoint REST de respuestas solo si el WebSocket lleva unos segundos caído.

## Errores

El filtro de excepciones traduce todo a frases para personas ("Algo salió inesperado. Intenta de nuevo en unos momentos."). El detalle técnico se queda en la consola del back

## Pruebas

```
npm test
```

Pruebas exigidas por el ejercicio, con entrada y salida esperada (`npm test` cubre las cuatro; en la pestaña "Clasificación IA" de la consola se repiten en vivo):

1. Solicitud clara con categoría y prioridad esperadas.
   - Entrada: `{"id":"T02","texto":"Me llegaron dos facturas por la misma compra. ¿Me ayudan a revisar el cobro?"}` → `facturacion` / `normal` / `revision: false`.
   - Entrada: `{"id":"T03","texto":"El sistema de ventas se cierra al confirmar cualquier pedido. Tenemos todas las cajas paradas y no hay otra forma de registrar pedidos."}` → `falla_tecnica` / `alta` / `revision: false`.
2. Solicitud ambigua que queda en revisión.
   - Entrada: `{"id":"T04","texto":"Desde el cambio de ayer me sale un aviso y no me deja avanzar. ¿Me ayudan?"}` → `otro` / `normal` / `revision: true`, con motivo que explica la ambigüedad.
3. Texto vacío o con espacios resuelto antes del clasificador.
   - Entrada: `{"id":"T05","texto":"   "}` → `otro` / `normal` / `revision: true` por `precheck`, sin llamar al modelo.
4. Respuesta inválida o fallo del clasificador sin perder el resto del lote.
   - En `npm test` el clasificador se reemplaza por uno que revienta en un ticket del medio: ese sale `otro` / `normal` / `revision: true` (`error_ia`) y los demás siguen normalmente. En vivo, una `GEMINI_API_KEY` inválida produce el mismo resultado por ticket sin tumbar el lote.
   - En los flujos de producción (crear ticket, pestaña "Clasificación IA") el mismo fallo se rescata con el motor local: la salida del caso 4 es exclusiva del lote, que es donde el PDF la exige.

## Archivos de prueba

```
node scripts/generar-pruebas.js
```

Crea `lote-pruebas.json` y `lote-pruebas.xlsx` (12 casos) para probar la carga masiva. `node scripts/generar-tareas.js` genera el Excel de tareas en el escritorio.

## Modo de IA elegido

Modelo en vivo (Gemini) con la salida forzada a JSON por esquema, más un modo local por palabras clave que corre con las mismas validaciones cuando no hay credenciales. Sin `GEMINI_API_KEY` el sistema sigue clasificando; con llave, la cadena de modelos hace failover sola.

## Registro de IA

Intercambio real con el asistente durante el desarrollo (datos ficticios de ejemplo):

- **Qué le pedí**: "Reglas para decidir la prioridad de un ticket de soporte: quiero que sea alta solo cuando la operación del cliente está completamente detenida, y normal en el resto. Dame 3 ejemplos límite."
- **Qué propuso**: una escala de tres niveles (alta / media / baja) con ejemplos.
- **Qué conservé**: la idea de "operación detenida sin alternativa" como la única puerta a la prioridad alta.
- **Qué ajusté**: descarté el nivel medio porque el ejercicio pide exactamente dos valores; la definición quedó en una sola frase dentro del prompt y en el modo local.
- **Cómo lo comprobé**: con T03 ("todas las cajas paradas") que debe salir `falla_tecnica` con `alta`, y con T12 ("El reporte tarda en cargar pero termina saliendo...") que debe salir `normal` aunque también reporta una falla. Ambas salidas se validan en `npm test` y en la pestaña "Clasificación IA" de la consola.

Respuestas que vienen del chat: la definición de la regla de prioridad. Respuestas preparadas para probar el código: los tickets T01-T12 de `lote-pruebas.json`. Además, cada corrida en vivo guarda el intercambio completo (`intercambio_ia`): prompt, modelo, respuesta cruda y rotaciones si las hubo.

## Una decisión técnica

La salida del modelo no se confía a la buena fe: se fuerza con `responseSchema` (enum cerrado) y aun así se valida campo por campo en el servidor, igual que la del modo local. Un modelo puede alucinar o cambiar de formato un día cualquiera; el contrato del ejercicio (categoría, prioridad, revisión, motivo) tiene que cumplirse siempre, y si no se cumple, el ticket pasa a revisión humana en vez de romper el lote.

La segunda: ante un fallo del modelo en vivo, el lote del reto cumple la salida estricta del PDF (`otro` / `normal` / revisión `true`) porque es la salida que se evalúa, pero los flujos de producción (crear ticket, analizar en la consola) se rescatan con el motor local por reglas. Una cuota agotada a las 3 a. m. no puede significar que todos los tickets de la noche amanezcan en revisión manual: el sistema sigue clasificando, marca como revisión solo lo que el motor local considera ambiguo, y el motivo deja rastro de que el modelo vivo no respondió. Ambas conductas se prueban en `npm test`.

## Un pendiente

Guardar las clasificaciones repetidas: si dos clientes escriben el mismo problema palabra por palabra, hoy se clasifica dos veces. Un caché corto (una hora) ahorraría llamadas y aceleraría la respuesta.
