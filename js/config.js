// ============================================================================
// SMS IASABEL - Configuración del Sistema
// ============================================================================
// Para conectar con tu proyecto real de Supabase ("SMS-IASABEL"):
// 1. Pega tu SUPABASE_URL (Settings -> API -> Project URL)
// 2. Pega tu SUPABASE_ANON_KEY (Settings -> API -> anon public key)
// Mientras ambos valores estén vacíos, la plataforma funcionará automáticamente
// en "Modo Demo Integrado" con persistencia local (localStorage).
// ============================================================================

export const APP_CONFIG = {
  APP_NAME: "SMS IASABEL",
  INSTITUTION: "Instituto Autónomo de Servicios de Aeropuertos Bolivarianos del Estado Lara (IASABEL)",
  AIRPORT: "Aeropuerto Internacional Jacinto Lara — Barquisimeto, Estado Lara",
  NORMATIVE_REF: "RAV 5 · RAV 139 · OACI Anexo 19 / Doc 9859",

  // === CREDENCIALES DE SUPABASE (Proyecto SMS-IASABEL en producción/nube) ===
  SUPABASE_URL: "https://tximffqkqyasyjllchyj.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_P-WkUF9cki6cTZMWg501Ww_0x9Uumx8",

  // Bucket privado para evidencias fotográficas y documentos
  STORAGE_BUCKET: "evidencias",

  // Clave de almacenamiento local para Modo Demo
  DEMO_STORAGE_KEY: "sms_iasabel_demo_db_v1",
  DEMO_SESSION_KEY: "sms_iasabel_demo_session_v1",
};

export function isSupabaseConfigured() {
  return Boolean(
    APP_CONFIG.SUPABASE_URL &&
      APP_CONFIG.SUPABASE_URL.startsWith("https://") &&
      APP_CONFIG.SUPABASE_ANON_KEY &&
      APP_CONFIG.SUPABASE_ANON_KEY.length > 20
  );
}
