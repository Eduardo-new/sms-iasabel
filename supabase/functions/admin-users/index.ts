// ============================================================================
// SMS IASABEL - Edge Function: admin-users
// RF-11: Creación segura de usuarios por parte del Administrador sin cerrar sesión
// Despliegue: supabase functions deploy admin-users
// ============================================================================

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Token requerido" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verificar identidad y rol 'administrador' del solicitante
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Sesión inválida" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: perfilSolicitante } = await adminClient
      .from("perfiles")
      .select("rol, activo")
      .eq("id", userData.user.id)
      .single();

    if (!perfilSolicitante || perfilSolicitante.rol !== "administrador" || !perfilSolicitante.activo) {
      return new Response(JSON.stringify({ error: "Solo el Administrador puede crear usuarios." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { nombre, correo, password, cargo, area_id, rol } = await req.json();
    if (!nombre || !correo || !password || !rol) {
      return new Response(JSON.stringify({ error: "Faltan datos obligatorios del usuario." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email: correo,
      password,
      email_confirm: true,
      user_metadata: { nombre, cargo: cargo || "Personal Operativo", rol },
    });

    if (createErr) throw createErr;

    // Actualizar campos adicionales del perfil
    const { data: perfil, error: perfilErr } = await adminClient
      .from("perfiles")
      .upsert({
        id: created.user.id,
        nombre,
        cargo: cargo || "Personal Operativo",
        area_id: area_id || null,
        correo,
        rol,
        activo: true,
      })
      .select()
      .single();

    if (perfilErr) throw perfilErr;

    return new Response(JSON.stringify({ ok: true, perfil }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
