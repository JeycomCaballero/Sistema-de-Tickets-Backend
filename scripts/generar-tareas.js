const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const TAREAS = [
  {
    Tarea: 'Conexion a Supabase por pooler (aws-1-us-west-2)',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Arranca y sincroniza tablas sin intervencion',
  },
  {
    Tarea: 'Login y registro con JWT (access 15m + refresh 7 dias)',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Refresh rota y revoca sesion',
  },
  {
    Tarea: 'Roles admin y user con guards por controlador',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Usuarios, tickets y clasificador protegidos',
  },
  {
    Tarea: 'Clasificador con Gemini y salida JSON por esquema',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'responseSchema con enum cerrado',
  },
  {
    Tarea: 'Precheck de texto vacio antes de llamar al modelo',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Cubre el caso 3 del reto',
  },
  {
    Tarea: 'Modo local sin credenciales con las mismas validaciones',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Sin GEMINI_API_KEY corre reglas locales',
  },
  {
    Tarea: 'Cadena de modelos 2026 con rotacion automatica',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: '429 o demora: pausa 2 min y pasa al siguiente',
  },
  {
    Tarea: 'Llave de Gemini por cabecera x-goog-api-key (no en la URL)',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Evita que la llave quede en logs',
  },
  {
    Tarea: 'Lote por archivo: .json o .xlsx hasta 2 MB',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'POST /api/clasificador/lote/archivo',
  },
  {
    Tarea: 'Columna nombre_archivo en ejecuciones_lote',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'DDL en sql/ actualizado',
  },
  {
    Tarea: 'Errores traducidos para el usuario y detalle tecnico en consola',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: '4xx warn con ruta, 5xx error con stack',
  },
  {
    Tarea: 'Aviso en consola cuando el admin queda con clave de ejemplo',
    Area: 'Back',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Semilla avisa si SEED_ADMIN_PASSWORD falta',
  },
  {
    Tarea: 'Archivos de prueba lote-pruebas.json y lote-pruebas.xlsx',
    Area: 'Pruebas',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: '12 casos cubriendo los 4 minimos del reto',
  },
  {
    Tarea: 'Pruebas unitarias de los 4 casos minimos',
    Area: 'Pruebas',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'npm test en back',
  },
  {
    Tarea: 'Landing, login, panel cliente y consola de soporte',
    Area: 'Front',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Tres roles de vista con rutas protegidas',
  },
  {
    Tarea: 'Clasificacion en vivo con trazabilidad paso a paso',
    Area: 'Front',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Pestana Clasificacion IA del admin',
  },
  {
    Tarea: 'Lotes con lectura en vivo fila por fila',
    Area: 'Front',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Revela un resultado cada 380 ms',
  },
  {
    Tarea: 'Carga masiva con arrastrar y soltar mas boton de descarga',
    Area: 'Front',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'Acepta .json y .xlsx',
  },
  {
    Tarea: 'Mensajes de error para personas, no para programadores',
    Area: 'Front',
    Estado: 'Hecha',
    Probada: 'Si',
    Funcional: 'Si',
    Notas: 'traducirError + error.tsx sin datos tecnicos',
  },
  {
    Tarea: 'Documentacion actualizada con lenguaje natural',
    Area: 'Docs',
    Estado: 'Hecha',
    Probada: 'No aplica',
    Funcional: 'No aplica',
    Notas: 'README, ruta de trabajo y lista de cambios',
  },
  {
    Tarea: 'Excel de tareas para marcar avance',
    Area: 'Docs',
    Estado: 'Hecha',
    Probada: 'No aplica',
    Funcional: 'No aplica',
    Notas: 'Este archivo',
  },
];

const destino = path.join(
  process.env.USERPROFILE || 'C:\\Users\\Jeycom',
  'Desktop',
  'Documentacion Task',
);
fs.mkdirSync(destino, { recursive: true });

const hoja = XLSX.utils.json_to_sheet(TAREAS, {
  header: ['Tarea', 'Area', 'Estado', 'Probada', 'Funcional', 'Notas'],
});
hoja['!cols'] = [{ wch: 52 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 46 }];
const libro = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(libro, hoja, 'tareas');
const ruta = path.join(destino, '04-Tareas.xlsx');
XLSX.writeFile(libro, ruta);

console.log('Listo: ' + ruta);
