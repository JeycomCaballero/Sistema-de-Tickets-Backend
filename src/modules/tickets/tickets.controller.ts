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
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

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

  @Get()
  @Roles('admin')
  todos(
    @Query('estado') estado?: string,
    @Query('prioridad') prioridad?: string,
    @Query('revision') revision?: string,
  ) {
    return this.tickets.todos({
      estado: estado || undefined,
      prioridad: prioridad || undefined,
      revision: revision === 'true' ? true : undefined,
    });
  }

  @Patch(':id')
  @Roles('admin')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ActualizarTicketDto,
  ) {
    return this.tickets.actualizar(id, dto);
  }

  @Get(':id')
  detalle(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() usuario: any) {
    return this.tickets.detalle(id, usuario.sub, usuario.rol === 'admin');
  }
}
