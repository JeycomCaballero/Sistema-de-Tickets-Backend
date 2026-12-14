import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { UsuariosService } from './usuarios.service';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CambiarRolDto } from './dto/cambiar-rol.dto';

@Controller('usuarios')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class UsuariosController {
  constructor(
    private readonly usuarios: UsuariosService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  listar() {
    return this.usuarios.listar();
  }

  @Patch(':id/activo')
  async alternar(@Param('id', ParseUUIDPipe) id: string) {
    const usuario = await this.usuarios.alternarActivo(id);
    if (!usuario.activo) {
      await this.auth.revocarSesionesDeUsuario(id);
    }
    return usuario;
  }

  @Patch(':id/rol')
  cambiarRol(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CambiarRolDto,
    @CurrentUser('sub') adminActualId: string,
  ) {
    return this.usuarios.cambiarRol(id, dto.rol, adminActualId);
  }
}
