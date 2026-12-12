import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface UsuarioAutenticado {
  sub: string;
  email: string;
  nombre: string;
  rol: 'admin' | 'user';
}

export const CurrentUser = createParamDecorator(
  (campo: keyof UsuarioAutenticado | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const usuario = request.user as UsuarioAutenticado;
    return campo ? usuario?.[campo] : usuario;
  },
);
