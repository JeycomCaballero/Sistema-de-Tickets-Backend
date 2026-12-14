import type { RolUsuario } from '../../entities/usuario.entity';

export interface UsuarioAutenticado {
  sub: string;
  sid: string;
  email: string;
  nombre: string;
  rol: RolUsuario;
}

export interface AuthenticatedRequest {
  user?: UsuarioAutenticado;
  headers: Record<string, string | string[] | undefined>;
}
