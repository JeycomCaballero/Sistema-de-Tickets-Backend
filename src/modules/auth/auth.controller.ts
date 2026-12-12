import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegistroDto } from './dto/registro.dto';
import { LoginDto } from './dto/login.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UsuarioAutenticado } from '../../common/decorators/current-user.decorator';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('registro')
  registrar(@Body() dto: RegistroDto) {
    return this.auth.registro(dto);
  }

  @Post('login')
  @HttpCode(200)
  entrar(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Get('perfil')
  @UseGuards(JwtAuthGuard)
  perfil(@CurrentUser() usuario: UsuarioAutenticado) {
    return usuario;
  }
}
