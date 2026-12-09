// ============================================================================
// SMS IASABEL - Edge Function: enviar-notificacion (Resend API)
// RF-07 / Prueba P-06: Envío automático de correos para eventos del ciclo SMS
// Despliegue: supabase functions deploy enviar-notificacion
// Secrets requeridos en Supabase:
//   RESEND_API_KEY=re_xxxxxxxxx
//   SMS_FROM_EMAIL=SMS IASABEL <onboarding@resend.dev>
// ============================================================================

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface NotificacionPayload {
  destinatario_id?: string | null;
  destinatario_correo: string;
  asunto: string;
  mensaje: string;
  tipo_evento: string;
  reporte_id?: string | null;
  accion_id?: string | null;
  codigo_reporte?: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "No autorizado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("SMS_FROM_EMAIL") || "SMS IASABEL <onboarding@resend.dev>";

    const payload: NotificacionPayload = await req.json();

    if (!payload.destinatario_correo || !payload.asunto || !payload.mensaje) {
      return new Response(
        JSON.stringify({ error: "Faltan campos requeridos: destinatario_correo, asunto, mensaje" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let enviadoCorreo = false;
    let detalleEnvio = "Registrada en base de datos";

    if (resendApiKey) {
      const htmlBody = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #dbe4ee; border-radius: 8px; overflow: hidden;">
          <div style="background: #0b2545; color: #ffffff; padding: 18px 24px;">
            <h2 style="margin: 0; font-size: 18px;">SMS IASABEL — Seguridad Operacional</h2>
            <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.85;">Aeropuerto Internacional Jacinto Lara · Barquisimeto, Estado Lara</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p style="margin-top: 0; font-weight: bold; color: #0b2545;">${payload.asunto}</p>
            <p style="white-space: pre-line;">${payload.mensaje}</p>
            ${
              payload.codigo_reporte
                ? `<div style="margin-top: 16px; padding: 12px; background: #f1f5f9; border-left: 4px solid #0284c7; border-radius: 4px;">
                    <strong>Código de reporte:</strong> ${payload.codigo_reporte}
                   </div>`
                : ""
            }
          </div>
          <div style="background: #f8fafc; padding: 12px 24px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
            Mensaje automático del Sistema de Gestión de la Seguridad Operacional (RAV 5 / RAV 139 / OACI Doc 9859).
          </div>
        </div>
      `;

      const resendResp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [payload.destinatario_correo],
          subject: `[SMS-IASABEL] ${payload.asunto}`,
          html: htmlBody,
        }),
      });

      if (resendResp.ok) {
        enviadoCorreo = true;
        detalleEnvio = "Correo enviado vía Resend API";
      } else {
        const errText = await resendResp.text();
        detalleEnvio = `Error Resend: ${errText}`;
      }
    } else {
      detalleEnvio = "RESEND_API_KEY no configurado; notificación guardada solo en BD";
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data, error } = await adminClient
      .from("notificaciones")
      .insert({
        destinatario_id: payload.destinatario_id || null,
        destinatario_correo: payload.destinatario_correo,
        asunto: payload.asunto,
        mensaje: payload.mensaje,
        tipo_evento: payload.tipo_evento || "sistema",
        reporte_id: payload.reporte_id || null,
        accion_id: payload.accion_id || null,
        enviado_correo: enviadoCorreo,
      })
      .select()
      .single();

    if (error) throw error;

    return new Response(
      JSON.stringify({ ok: true, enviado_correo: enviadoCorreo, detalle: detalleEnvio, notificacion: data }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
