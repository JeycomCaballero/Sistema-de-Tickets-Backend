# Registro de uso de IA

Registro breve de uso de IA durante el desarrollo del reto, como pide la
práctica: qué se le pidió a la IA, qué se conservó, ajustó o descartó, y cómo
se comprobó cada decisión. Todos los datos de tickets usados en pruebas son
ficticios o provienen del `tickets.json` oficial del reto.

Se marcan los dos orígenes que exige la práctica:

- **[CHAT]** respuesta real de un chat con IA (asistente de desarrollo).
- **[PREPARADA]** respuesta preparada por nosotros para probar el código
  (fixtures de los tests).

---

## 1. Modo de IA del clasificador

La solución implementa **simulación local por defecto** (sin credenciales) y
**Gemini en vivo opcional** (`GEMINI_API_KEY`). Ambos pasan por el mismo flujo
de validación: dominio cerrado de categorías/prioridades, `revision` booleano y
motivo con contenido. Cada salida queda marcada con su fuente:
`gemini | local | precheck | error_ia`.

### 1.1 Respuesta real ante un ticket ficticio [PREPARADA → simulación local]

Ticket ficticio creado para esta documentación:

> "No puedo entrar al panel con mi clave, me la resetiaron ayer y nada.
> Además me sale un aviso raro."

Salida real del clasificador en modo simulación local (misma que entrega la
API, ver código en `clasificador.service.ts → reglasLocales`):

```json
{
  "categoria": "otro",
  "prioridad": "normal",
  "revision": true,
  "motivo": "Mensaje ambiguo o mezcla varios temas: falta informacion para clasificarlo con certeza.",
  "fuente": "local",
  "intercambioIa": {
    "modo": "simulacion-local",
    "resultadoSimulado": {
      "categoria": "otro",
      "prioridad": "normal",
      "revision": true,
      "motivo": "Mensaje ambiguo o mezcla varios temas: falta informacion para clasificarlo con certeza."
    }
  }
}
```

**Por qué es una respuesta válida:** categoría y prioridad dentro del dominio,
`revision` booleano, motivo con contenido, e `id` preservado en el lote. El
mensaje mezcla un tema de acceso con un aviso sin contexto: la regla de
ambigüedad (2 señales de categoría o marcadores vagos) lo manda a revisión
humana, exactamente lo que la práctica pide.

### 1.2 Cómo se reproduce una salida FALLIDA [PREPARADA]

En `clasificador.service.spec.ts` y `test/app.e2e-spec.ts` se prepararon
respuestas fallidas para probar el camino de error:

1. **Modelo que inventa una categoría** (`"categoria": "ventas"`, fuera del
   dominio) → la validación la rechaza y el ticket cae a
   `{ otro, normal, revision: true }` con `fuente: error_ia`.
2. **Caída de red al llamar al modelo** (`fetch` que lanza) → mismo fallback.
3. **HTTP 500 del modelo** → mismo fallback.
4. **En el lote** (`lote.controller.spec.ts`): el clasificador explota para el
   primer ticket y el resto del lote se entrega completo y en orden.

En los cuatro casos el ticket sobrevive: el método `clasificar()` nunca lanza.

---

## 2. Intercambios del chat de IA durante el desarrollo

### Intercambio 1 — heurística local para los tickets oficiales [CHAT]

- **Qué se pidió:** ajustar las reglas locales del clasificador para que el
  `tickets.json` oficial del reto clasifique correctamente en modo simulación
  (antes estaban afinadas a un archivo de ejemplo distinto).
- **Propuesta de la IA:** detectar "se cierra" como falla técnica, tratar
  "aviso sin contexto / no me deja avanzar" como marcas de ambigüedad, y dejar
  como claro (sin revisión) lo que no encaja en ninguna categoría pero es una
  solicitud concreta.
- **Qué se conservó:** todo el enfoque.
- **Qué se ajustó:** la regla de ambigüedad original (`"cualquier mensaje sin
  señal = revisión"`) marcaba como ambiguo el T06 del reto (cambio de color de
  un reporte), que la práctica clasifica como claro. Se cambió a: ambiguo solo
  si hay 2+ señales de categoría o marcadores vagos.
- **Cómo se comprobó:** script de verificación con los 6 tickets oficiales
  (T01 acceso/normal, T02 facturacion/normal — coincide con el JSON de ejemplo
  de la práctica —, T03 falla_tecnica/alta, T04 ambiguo, T05 vacío, T06
  otro/normal) → 6/6 correctos; después quedó cubierto por
  `clasificador.service.spec.ts` (casos 1, 2 y 3 del reto).

### Intercambio 2 — cómo probar que un fallo no aborta el lote [CHAT]

- **Qué se pidió:** diseñar la prueba del caso 4 del reto (fallo del
  clasificador sin perder el resto del lote) sin depender de la base de datos.
- **Propuesta de la IA:** espiar `clasificar()` con un
  `mockRejectedValueOnce` para el primer ticket y afirmar que el lote entrega
  los 3 resultados en orden, con el fallado en `otro/normal/revision: true`;
  y una versión e2e (HTTP) con `fetch` simulado: la primera llamada al modelo
  explota y las siguientes devuelven salidas válidas.
- **Qué se conservó:** ambas pruebas tal cual (`lote.controller.spec.ts` y el
  caso 4 de `test/app.e2e-spec.ts`).
- **Qué se descartó:** bootear la app completa en el e2e (requiere Postgres
  real para TypeORM); se montó solo el módulo del clasificador con repos
  simulados y el guard de JWT simulado con payload de admin.
- **Cómo se comprobó:** `npm test` y `npm run test:e2e` en la máquina de
  desarrollo, con las salidas esperadas de la tabla del README.

### Intercambio 3 — front con la arquitectura de LiveBid [CHAT]

- **Qué se pidió:** construir el front replicando la organización del front de
  LiveBid (`api/config` + `api/services`, store Zustand con persist, features
  con `components/hooks/schemas`, providers, interceptor de token, React Query).
- **Propuesta de la IA:** la estructura completa de archivos, el flujo de
  sesión (login → store → interceptor → 401 logout), y las tres vistas
  (landing, panel del usuario, admin con tickets/lote/usuarios).
- **Qué se conservó:** organización, patrones y flujo de sesión.
- **Qué se ajustó:** en LiveBid el refresh de sesión usa Supabase; aquí hay un
  solo token JWT de 8h emitido por el Back, así que el interceptor hace
  logout directo en 401. El failover de API (Azure/Render) de LiveBid no
  aplica y se omitió.
- **Cómo se comprobó:** `npm run dev` + `npm run lint` sin errores, flujo
  manual de registro → crear ticket → ver clasificación → panel admin
  (filtros, lote, usuarios) con el Back corriendo.

---

## 3. Verificación sugerida para el entrevistador

```bash
npm test            # los 4 casos del reto (servicio y controlador)
npm run test:e2e    # los mismos casos via HTTP, con BD simulada
```

y en vivo, con la BD configurada y el Back corriendo:

```bash
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@demo.com","password":"admin123"}'
# copia el token y:
curl -X POST http://localhost:3001/api/clasificador/lote \
  -H "Authorization: Bearer <TOKEN>"
```

El lote devuelve los 6 tickets oficiales en orden, con los resultados de la
sección 1.1 (tabla completa en el README).
