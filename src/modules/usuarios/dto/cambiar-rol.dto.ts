import { IsIn } from 'class-validator';
import { RolUsuario } from '../../../entities/usuario.entity';

export class CambiarRolDto {
  @IsIn([RolUsuario.ADMIN, RolUsuario.USER], { message: 'Rol invalido' })
  rol: RolUsuario;
}
