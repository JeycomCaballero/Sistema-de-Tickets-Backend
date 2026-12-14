const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const CASOS = [
  {
    id: 'T01',
    texto:
      'Cambie de celular y no puedo iniciar sesion. Puedo seguir atendiendo desde el equipo de caja.',
  },
  {
    id: 'T02',
    texto:
      'Me llegaron dos facturas por la misma compra. Me ayudan a revisar el cobro?',
  },
  {
    id: 'T03',
    texto:
      'El sistema de ventas se cierra al confirmar cualquier pedido. Tenemos todas las cajas paradas y no hay otra forma de registrar pedidos.',
  },
  {
    id: 'T04',
    texto:
      'Desde el cambio de ayer me sale un aviso y no me deja avanzar. Me ayudan?',
  },
  { id: 'T05', texto: '   ' },
  {
    id: 'T06',
    texto: 'Pueden agregar una opcion para cambiar el color del reporte?',
  },
  {
    id: 'T07',
    texto:
      'Se bloquea la cuenta cada vez que la abro y el codigo de verificacion nunca llega. Tengo pedidos pendientes por despachar.',
  },
  {
    id: 'T08',
    texto:
      'La plataforma no abre desde ninguno de los equipos de la tienda. No podemos vender en todo el dia y no hay otra forma de despachar.',
  },
  { id: 'T09', texto: 'No se que pasa, algo raro tiene la pagina desde ayer.' },
  { id: 'T10', texto: '' },
  {
    id: 'T11',
    texto:
      'Quisiera saber si puedo cambiar la direccion de facturacion de mi suscripcion.',
  },
  {
    id: 'T12',
    texto:
      'El reporte tarda en cargar pero termina saliendo. Solo queria avisarlo.',
  },
];

const raiz = path.resolve(__dirname, '..');

fs.writeFileSync(
  path.join(raiz, 'lote-pruebas.json'),
  JSON.stringify(CASOS, null, 2) + '\n',
  'utf8',
);

const hoja = XLSX.utils.json_to_sheet(CASOS, { header: ['id', 'texto'] });
const libro = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(libro, hoja, 'tickets');
XLSX.writeFile(libro, path.join(raiz, 'lote-pruebas.xlsx'));

console.log('Listo: lote-pruebas.json y lote-pruebas.xlsx en ' + raiz);
