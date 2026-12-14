import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { TicketsService } from './tickets.service';
import { CrearTicketDto } from './dto/crear-ticket.dto';
import { ActualizarTicketDto } from './dto/actualizar-ticket.dto';
import { ResponderTicketDto } from './dto/responder-ticket.dto';
import { FiltroTicketsDto } from './dto/filtro-tickets.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UsuarioAutenticado } from '../../common/interfaces/authenticated-request.interface';
import type { ImagenAdjunta } from '../../entities/respuesta.entity';

const LIMITE_IMAGEN = 5 * 1024 * 1024;
const EXTENSIONES_PERMITIDAS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const MIME_PERMITIDOS = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

interface ArchivoImagen {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
  size: number;
}

function dirUploads(): string {
  const dir = path.join(process.cwd(), 'uploads');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

@Controller('tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  crear(
    @CurrentUser() usuario: UsuarioAutenticado,
    @Body() dto: CrearTicketDto,
  ) {
    return this.tickets.crear(usuario.sub, usuario.email, usuario.nombre, dto);
  }

  @Get('mios')
  mios(@CurrentUser('sub') usuarioId: string) {
    return this.tickets.mios(usuarioId);
  }

  @Get('estadisticas')
  @Roles('admin')
  estadisticas() {
    return this.tickets.estadisticas();
  }

  @Get('reporte')
  @Roles('admin')
  async reporte(@Query() filtros: FiltroTicketsDto, @Res() res: Response) {
    const csv = await this.tickets.reporteCsv(filtros);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="reporte-tickets-${stamp}.csv"`,
    );
    res.send(csv);
  }

  @Get()
  @Roles('admin')
  todos(@Query() filtros: FiltroTicketsDto) {
    return this.tickets.todos(filtros);
  }

  @Patch(':id')
  @Roles('admin')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ActualizarTicketDto,
  ) {
    return this.tickets.actualizar(id, dto);
  }

  @Post(':id/cerrar')
  cerrar(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: UsuarioAutenticado,
  ) {
    return this.tickets.cerrar(id, usuario.sub, usuario.rol === 'admin');
  }

  @Post(':id/respuestas')
  responder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: UsuarioAutenticado,
    @Body() dto: ResponderTicketDto,
  ) {
    return this.tickets.responder(
      id,
      usuario.sub,
      usuario.nombre,
      usuario.email,
      usuario.rol === 'admin',
      dto,
    );
  }

  @Post(':id/imagenes')
  @UseInterceptors(
    FileInterceptor('imagen', { limits: { fileSize: LIMITE_IMAGEN } }),
  )
  subirImagen(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() archivo?: ArchivoImagen,
  ): ImagenAdjunta {
    if (!archivo || !archivo.buffer || archivo.size === 0) {
      throw new BadRequestException('Sube una imagen (jpg, png, gif o webp).');
    }
    const ext = path.extname(archivo.originalname ?? '').toLowerCase();
    if (!EXTENSIONES_PERMITIDAS.includes(ext)) {
      throw new BadRequestException(
        'Formato de imagen no permitido (usa jpg, png, gif o webp).',
      );
    }
    if (!MIME_PERMITIDOS.includes(archivo.mimetype)) {
      throw new BadRequestException('El archivo no es una imagen valida.');
    }
    const dir = dirUploads();
    const nombre = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(path.join(dir, nombre), archivo.buffer);
    return {
      url: `/uploads/${nombre}`,
      nombre: archivo.originalname,
      tipo: archivo.mimetype,
      tamano: archivo.size,
    };
  }

  @Get(':id')
  detalle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: UsuarioAutenticado,
  ) {
    return this.tickets.detalle(id, usuario.sub, usuario.rol === 'admin');
  }
}
