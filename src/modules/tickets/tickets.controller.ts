import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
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

@Controller('tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  crear(@CurrentUser('sub') usuarioId: string, @Body() dto: CrearTicketDto) {
    return this.tickets.crear(usuarioId, dto);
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
      usuario.rol === 'admin',
      dto,
    );
  }

  @Get(':id')
  detalle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: UsuarioAutenticado,
  ) {
    return this.tickets.detalle(id, usuario.sub, usuario.rol === 'admin');
  }
}
