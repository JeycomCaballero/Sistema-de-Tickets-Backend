import { Injectable, Logger } from '@nestjs/common';

export interface DestinoCorreo {
  email: string;
  nombre: string;
}

export interface DatosTicketCorreo {
  id: string;
  titulo?: string | null;
  texto: string;
}

const API_BREVO = 'https://api.brevo.com/v3/smtp/email';

function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function basePlantilla(titulo: string, cuerpoHtml: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,.08)">
        <tr><td style="background:#0f766e;padding:20px 28px">
          <p style="margin:0;color:#ffffff;font-size:16px;font-weight:600;letter-spacing:.2px">TicketFlow · Mesa de soporte</p>
        </td></tr>
        <tr><td style="padding:28px 28px 8px 28px">
          <h1 style="margin:0 0 12px 0;color:#0f172a;font-size:20px;font-weight:700">${escapar(titulo)}</h1>
        </td></tr>
        <tr><td style="padding:0 28px 24px 28px">${cuerpoHtml}</td></tr>
        <tr><td style="padding:0 28px 24px 28px">
          <p style="margin:0;color:#64748b;font-size:12px;line-height:1.5;border-top:1px solid #e2e8f0;padding-top:16px">
            Este mensaje se envio automaticamente desde TicketFlow. Si no creaste esta solicitud, puedes ignorar este correo.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function tarjetaTicket(ticket: DatosTicketCorreo): string {
  const titulo = ticket.titulo?.trim() || `Ticket ${ticket.id.slice(0, 8)}`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc">
    <tr><td style="padding:14px 16px">
      <p style="margin:0 0 4px 0;color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:.6px">Ticket</p>
      <p style="margin:0 0 8px 0;color:#0f172a;font-size:15px;font-weight:600">${escapar(titulo)}</p>
      <p style="margin:0;color:#475569;font-size:13px;line-height:1.5">${escapar(ticket.texto.slice(0, 280))}${ticket.texto.length > 280 ? '…' : ''}</p>
    </td></tr>
  </table>`;
}

@Injectable()
export class NotificacionesService {
  private readonly logger = new Logger(NotificacionesService.name);

  private clave(): string | null {
    const k = process.env.BREVO_API_KEY?.trim();
    return k || null;
  }

  private remitente(): { email: string; name: string } {
    return {
      email: process.env.BREVO_EMAIL_REMITENTE?.trim() || 'no-reply@ticketflow.local',
      name: process.env.BREVO_NOMBRE_REMITENTE?.trim() || 'TicketFlow',
    };
  }

  private async enviar(
    destino: DestinoCorreo,
    asunto: string,
    html: string,
  ): Promise<boolean> {
    const apiKey = this.clave();
    if (!apiKey) {
      this.logger.warn('BREVO_API_KEY sin configurar: no se envia correo (modo silencioso).');
      return false;
    }
    if (!destino?.email) {
      this.logger.debug(`Sin destinatario para "${asunto}": se omite el envio.`);
      return false;
    }
    try {
      const resp = await fetch(API_BREVO, {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: this.remitente(),
          to: [{ email: destino.email, name: destino.nombre }],
          subject: asunto,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!resp.ok) {
        const cuerpo = await resp.text().catch(() => '');
        this.logger.warn(`Brevo respondio ${resp.status}: ${cuerpo.slice(0, 200)}`);
        return false;
      }
      this.logger.log(`Correo enviado a ${destino.email}: "${asunto}".`);
      return true;
    } catch (error) {
      this.logger.warn('Fallo enviando correo por Brevo: ' + (error as Error).message);
      return false;
    }
  }

  async avisarProcesando(destino: DestinoCorreo, ticket: DatosTicketCorreo): Promise<void> {
    const cuerpo =
      `<p style="margin:0 0 8px 0;color:#334155;font-size:15px;line-height:1.6">Hola ${escapar(destino.nombre)},</p>
       <p style="margin:0 0 8px 0;color:#334155;font-size:15px;line-height:1.6">Tu solicitud de soporte fue recibida y <strong>se esta procesando</strong>. El equipo de soporte la revisara y te respondera a la brevedad.</p>`
      + tarjetaTicket(ticket) +
      `<p style="margin:16px 0 0 0;color:#64748b;font-size:13px;line-height:1.5">Puedes seguir el estado de tu ticket desde el portal de TicketFlow.</p>`;
    await this.enviar(
      destino,
      'Tu ticket se esta procesando · TicketFlow',
      basePlantilla('Recibimos tu solicitud', cuerpo),
    );
  }

  async avisarRespondido(
    destino: DestinoCorreo,
    ticket: DatosTicketCorreo,
    respuesta: string,
  ): Promise<void> {
    const cuerpo =
      `<p style="margin:0 0 8px 0;color:#334155;font-size:15px;line-height:1.6">Hola ${escapar(destino.nombre)},</p>
       <p style="margin:0 0 8px 0;color:#334155;font-size:15px;line-height:1.6">Tu ticket <strong>fue procesado y recibio una respuesta</strong> del equipo de soporte.</p>`
      + tarjetaTicket(ticket) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:12px 0;border-left:3px solid #0f766e;background:#f0fdfa;border-radius:6px">
         <tr><td style="padding:12px 14px">
           <p style="margin:0 0 4px 0;color:#0f766e;font-size:11px;text-transform:uppercase;letter-spacing:.6px">Respuesta del equipo</p>
           <p style="margin:0;color:#0f172a;font-size:14px;line-height:1.55">${escapar(respuesta.slice(0, 600))}${respuesta.length > 600 ? '…' : ''}</p>
         </td></tr>
       </table>
       <p style="margin:16px 0 0 0;color:#64748b;font-size:13px;line-height:1.5">Entra a TicketFlow para ver el hilo completo y responder.</p>`;
    await this.enviar(
      destino,
      'Tu ticket recibio una respuesta · TicketFlow',
      basePlantilla('Hay una respuesta en tu ticket', cuerpo),
    );
  }

  async avisarResuelto(destino: DestinoCorreo, ticket: DatosTicketCorreo): Promise<void> {
    const cuerpo =
      `<p style="margin:0 0 8px 0;color:#334155;font-size:15px;line-height:1.6">Hola ${escapar(destino.nombre)},</p>
       <p style="margin:0 0 8px 0;color:#334155;font-size:15px;line-height:1.6">Tu ticket fue <strong>atendido y marcado como resuelto</strong>. Si el problema persiste, puedes reabrirlo respondiendo desde el portal.</p>`
      + tarjetaTicket(ticket) +
      `<p style="margin:16px 0 0 0;color:#64748b;font-size:13px;line-height:1.5">Gracias por usar TicketFlow.</p>`;
    await this.enviar(
      destino,
      'Tu ticket fue resuelto · TicketFlow',
      basePlantilla('Caso solucionado', cuerpo),
    );
  }
}
