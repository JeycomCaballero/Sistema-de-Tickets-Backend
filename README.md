# TicketFlow — Back (API del reto "Clasificar solicitudes de soporte")

API NestJS que lee `tickets.json` (el lote del reto), clasifica cada ticket con
IA y devuelve la lista de resultados **conservando el orden**. También expone
un mini-CRM de soporte (usuarios, tickets individuales, filtros de admin) con
JWT y roles, siguiendo la misma arquitectura y reglas que LiveBid.

## Arquitectura y organización (misma que LiveBid/Back)

```
src/
├── common/
│   ├── decorators/     roles.decorator.ts, current-user.decorator.ts
│   └── guards/         jwt-auth.guard.ts, roles.guard.ts
├── config/            typeorm.config.ts (Postgres de Supabase)
├── modules/
│   ├── auth/           registro, login, perfil (JWT 8h, bcryptjs)
│   ├── usuarios/       listado y activar/desactivar (solo admin) + semilla demo
│   ├── tickets/        crear (clasifica al instante), mios, todos, actualizar
│   └── clasificador/   clasificador.service.ts (IA) + lote.controller.ts (reto)
├── app.module.ts       importa AuthModule, Usuarios, Tickets, Clasificador
└── main.ts             prefijo /api, ValidationPipe whitelist, CORS por FRONTEND_URL
```

Reglas heredadas de LiveBid: un módulo por dominio con `controller / service /
module / dto / entities`, guards globales por composición `@UseGuards(JwtAuthGuard,
RolesGuard)`, DTOs con class-validator, secretos SIEMPRE por variables de
entorno y errores con mensajes en español.

## Ejecución

```bash
npm install
cp .env.example .env        # y completa los valores (abajo)
npm run start:dev          # http://localhost:3001/api
```

### Variables del `.env`

| Variable | Para qué |
|---|---|
| `PORT` | Puerto del Back (3001 para no chocar con LiveBid) |
| `DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_NAME` | Postgres de Supabase (cadena del pooler "Session mode", puerto 5432) |
| `JWT_SECRET` | Firma de los tokens: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GEMINI_API_KEY` | **Vacía = modo simulación local** (la demo completa funciona sin credenciales) |
| `GEMINI_MODEL` | Modelo en vivo (por defecto `gemini-2.0-flash`) |
| `TICKETS_PATH` | Ruta del archivo del reto, relativa a la raíz del Back |
| `FRONTEND_URL` | Origen del front para CORS (http://localhost:3000) |

Al arrancar, TypeORM crea las tablas (`synchronize` en desarrollo; en
producción usaría `sql/script.sql` con `synchronize: false`) y la semilla crea
dos cuentas demo: **admin@demo.com / admin123** y **user@demo.com / user1234**
(cámbialas antes de exponer el servicio).

## Modo de IA elegido

**Simulación local por defecto + Gemini en vivo opcional**, el mismo flujo de
validación para ambos:

- **Sin `GEMINI_API_KEY`** (como viene): heurística local que reproduce el
  contrato del prompt (dominio cerrado, `alta` solo con la operación detenida
  sin alternativa, ambiguo → revisión). Permite repetir la ejecución sin
  credenciales, como pide el reto.
- **Con `GEMINI_API_KEY`**: llamada a `generateContent` con `responseSchema`
  forzando el JSON de 4 campos (`categoria`, `prioridad`, `revision`, `motivo`),
  `temperature: 0` y timeout de 15 s.
- Todo intercambio (prompt, respuesta cruda o error) queda registrado en
  `clasificaciones.intercambio_ia` y marcado con `fuente`:
  `gemini | local | precheck | error_ia`.

## Endpoint del lote (el que pide el reto)

```
POST /api/clasificador/lote        (JWT de admin)
```

Lee `tickets.json` de la raíz del Back y responde un arreglo en el mismo orden:

```json
[
  { "id": "T02", "categoria": "facturacion", "prioridad": "normal",
    "revision": false, "motivo": "El ticket trata de pagos, facturas, cobros o suscripciones." }
]
```

Resto de endpoints: `POST /auth/registro`, `POST /auth/login`, `GET /auth/perfil`,
`POST /tickets` (clasifica al instante), `GET /tickets/mios`, `GET /tickets` (admin,
filtros `estado|prioridad|revision`), `PATCH /tickets/:id` (admin),
`GET /usuarios` y `PATCH /usuarios/:id/activo` (admin).

## Pruebas: los 4 casos mínimos del reto

Con `npm test` (y `npm run test:e2e` para la versión HTTP):

| # | Caso | Entrada | Salida esperada |
|---|---|---|---|
| 1 | Clara con categoría y prioridad esperadas | "El sistema de ventas se cierra al confirmar cualquier pedido. Tenemos todas las cajas paradas y no hay otra forma de registrar pedidos." | `falla_tecnica / alta / revision: false` |
| 2 | Ambigua que queda en revisión | "Desde el cambio de ayer me sale un aviso y no me deja avanzar. ¿Me ayudan?" | `otro / normal / revision: true` |
| 3 | Vacío o solo espacios, antes del clasificador | `"   "` | `otro / normal / revision: true`, `fuente: precheck` (nunca se llama al modelo) |
| 4 | Fallo o salida inválida sin perder el lote | fetch al modelo que explota / categoría fuera de dominio | el ticket cae a `otro / normal / revision: true` (`fuente: error_ia`) y el resto del lote se entrega completo, en orden |

Dónde está cada caso:

- `src/modules/clasificador/clasificador.service.spec.ts` — casos 1 a 4 a nivel
  de servicio (incluye salida válida del modelo y salida con categoría
  inventada, para probar la validación de dominio).
- `src/modules/clasificador/lote.controller.spec.ts` — orden conservado y
  "un fallo no aborta el lote".
- `test/app.e2e-spec.ts` — los mismos casos vía HTTP
  `POST /api/clasificador/lote`, con 401 sin token, repos simulados y el fallo
  del modelo forzado.

## Decisión técnica y su razón

**El clasificador nunca lanza: toda falla o salida inválida de la IA cae a
`{ otro, normal, revision: true }`.** La regla del reto exige no perder tickets
ni el lote; delegar esa decisión a cada caller (¿lanza? ¿marca?) invitaría a
olvidarla en algún camino. Centralizada en el servicio, con validación de
dominio (categoría/prioridad permitidas, `revision` booleano, motivo con
contenido) y un doble `try/catch` en el controlador del lote, la garantía vale
para el lote, para el endpoint de tickets individuales y para cualquier uso
futuro del servicio.

## Pendiente / mejora prioritaria

**Evaluar el clasificador con un set etiquetado y few-shot en el prompt.** La
heurística local y el prompt actual funcionan con los casos del reto, pero no
hay métrica de acierto sobre mensajes nuevos. Lo primero que haría: 30-50
tickets reales anonimizados con categoría/prioridad anotadas, correr el lote
contra ellos y medir acierto/revisiones innecesarias; con eso, añadir ejemplos
few-shot al prompt o ajustar los umbrales de ambigüedad.

## Notas

- Contraseñas con bcryptjs (hash, nunca en claro); el JWT viaja solo en el
  header `Authorization: Bearer`.
- `sql/script.sql` es el esquema de referencia para producción.
- `REGISTRO_IA.md` documenta el uso de IA durante el desarrollo (qué se pidió,
  qué se conservó/ajustó/descartó y cómo se verificó).
