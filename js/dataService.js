// ============================================================================
// SMS IASABEL - Capa de Datos Dual (Supabase Real + Modo Demo con RLS simulado)
// ============================================================================

import { APP_CONFIG, isSupabaseConfigured } from "./config.js";
import { calcularRiesgoOACI } from "./oaci.js";
import { createDemoSeedData } from "./demoSeed.js";

let supabaseClient = null;

function getSupabase() {
  if (!isSupabaseConfigured()) return null;
  if (!supabaseClient) {
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error("La librería supabase-js no se cargó correctamente.");
    }
    supabaseClient = window.supabase.createClient(
      APP_CONFIG.SUPABASE_URL,
      APP_CONFIG.SUPABASE_ANON_KEY
    );
  }
  return supabaseClient;
}

function uid(prefix = "id") {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("No se pudo leer el archivo adjunto."));
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// Almacén del Modo Demo (localStorage + RLS y Triggers simulados)
// ============================================================================
function loadDemoDB() {
  const raw = localStorage.getItem(APP_CONFIG.DEMO_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // Regenerar si está corrupto
    }
  }
  const seed = createDemoSeedData();
  saveDemoDB(seed);
  return seed;
}

function saveDemoDB(db) {
  localStorage.setItem(APP_CONFIG.DEMO_STORAGE_KEY, JSON.stringify(db));
}

function getDemoSessionUser(db) {
  const userId = localStorage.getItem(APP_CONFIG.DEMO_SESSION_KEY);
  if (!userId) return null;
  return db.perfiles.find((p) => p.id === userId && p.activo) || null;
}

function pushDemoAudit(db, user, tabla, registroId, accion, antes, despues) {
  const nextId = db.auditoria.reduce((m, item) => Math.max(m, item.id || 0), 0) + 1;
  db.auditoria.unshift({
    id: nextId,
    tabla_afectada: tabla,
    registro_id: String(registroId),
    accion,
    valores_anteriores: antes ? structuredClone(antes) : null,
    valores_nuevos: despues ? structuredClone(despues) : null,
    usuario_id: user ? user.id : null,
    usuario_correo: user ? user.correo : "sistema@iasabel.gob.ve",
    fecha: new Date().toISOString(),
  });
}

function pushDemoNotification(db, payload) {
  db.notificaciones.unshift({
    id: uid("not"),
    destinatario_id: payload.destinatario_id || null,
    destinatario_correo: payload.destinatario_correo,
    asunto: payload.asunto,
    mensaje: payload.mensaje,
    tipo_evento: payload.tipo_evento || "sistema",
    reporte_id: payload.reporte_id || null,
    accion_id: payload.accion_id || null,
    enviado_correo: true, // Simulado en modo demo
    leida: false,
    fecha_envio: new Date().toISOString(),
  });
}

function enrichDemoReport(db, r, currentUser) {
  const area = db.areas.find((a) => a.id === Number(r.area_id));
  const tipo = db.tipos_suceso.find((t) => t.id === Number(r.tipo_suceso_id));
  const repUser = db.perfiles.find((p) => p.id === r.reportante_id);
  const evalObj = db.evaluaciones_riesgo.find((e) => e.reporte_id === r.id) || null;
  const evalUser = evalObj ? db.perfiles.find((p) => p.id === evalObj.evaluador_id) : null;
  const acciones = db.acciones_correctivas
    .filter((a) => a.reporte_id === r.id)
    .map((a) => {
      const resp = db.perfiles.find((p) => p.id === a.responsable_id);
      return {
        ...a,
        responsable_nombre: resp ? resp.nombre : "Sin asignar",
        responsable_correo: resp ? resp.correo : "",
        evidencias: db.evidencias.filter((ev) => ev.accion_id === a.id),
      };
    });
  const evidencias = db.evidencias.filter((ev) => ev.reporte_id === r.id && !ev.accion_id);

  // RF-03: Enmascarar identidad en reportes confidenciales frente a otros usuarios
  const ocultarIdentidad = r.es_confidencial && currentUser && r.reportante_id !== currentUser.id;

  return {
    ...r,
    area_nombre: area ? area.nombre : "Sin área",
    tipo_suceso_nombre: tipo ? tipo.nombre : "Sin tipo",
    reportante_nombre: ocultarIdentidad ? "Reporte Confidencial" : (repUser ? repUser.nombre : "Usuario"),
    reportante_cargo: ocultarIdentidad ? "Identidad protegida (RF-03)" : (repUser ? repUser.cargo : ""),
    evaluacion: evalObj
      ? {
          ...evalObj,
          evaluador_nombre: evalUser ? evalUser.nombre : "Oficial SMS",
        }
      : null,
    indice_riesgo: evalObj ? evalObj.indice_riesgo : null,
    tolerabilidad: evalObj ? evalObj.tolerabilidad : null,
    probabilidad: evalObj ? evalObj.probabilidad : null,
    severidad: evalObj ? evalObj.severidad : null,
    acciones,
    evidencias,
  };
}

// ============================================================================
// API Pública Unificada (DataService)
// ============================================================================
export const DataService = {
  isDemoMode() {
    return !isSupabaseConfigured();
  },

  resetDemoData() {
    localStorage.removeItem(APP_CONFIG.DEMO_STORAGE_KEY);
    localStorage.removeItem(APP_CONFIG.DEMO_SESSION_KEY);
    loadDemoDB();
  },

  getDemoAccounts() {
    const db = loadDemoDB();
    return db.perfiles.filter((p) => p.activo);
  },

  // --------------------------------------------------------------------------
  // MÓDULO 1: Autenticación y Sesión
  // --------------------------------------------------------------------------
  async getCurrentUser() {
    if (this.isDemoMode()) {
      const db = loadDemoDB();
      return getDemoSessionUser(db);
    }

    const sb = getSupabase();
    const { data: sessionData, error } = await sb.auth.getSession();
    if (error || !sessionData.session) return null;

    const userId = sessionData.session.user.id;
    const { data: perfil, error: pErr } = await sb
      .from("perfiles")
      .select("*, areas(nombre)")
      .eq("id", userId)
      .single();

    if (pErr || !perfil || !perfil.activo) return null;
    return { ...perfil, area_nombre: perfil.areas?.nombre || "" };
  },

  async login(correo, password) {
    const emailClean = String(correo || "").trim().toLowerCase();
    if (!emailClean || !password) {
      throw new Error("Debe ingresar correo electrónico y contraseña.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const user = db.perfiles.find((p) => p.correo.toLowerCase() === emailClean);
      if (!user) {
        throw new Error("Credenciales inválidas. Verifique su correo o contraseña.");
      }
      if (!user.activo) {
        throw new Error("Su cuenta se encuentra desactivada. Contacte al Administrador.");
      }
      if (user.password_demo !== password) {
        throw new Error("Contraseña incorrecta. Acceso rechazado.");
      }
      localStorage.setItem(APP_CONFIG.DEMO_SESSION_KEY, user.id);
      return user;
    }

    const sb = getSupabase();
    const { data, error } = await sb.auth.signInWithPassword({
      email: emailClean,
      password,
    });
    if (error) {
      throw new Error("Credenciales inválidas o cuenta no confirmada.");
    }
    const { data: perfil, error: pErr } = await sb
      .from("perfiles")
      .select("*, areas(nombre)")
      .eq("id", data.user.id)
      .single();

    if (pErr || !perfil) {
      throw new Error("El usuario no posee un perfil configurado en el sistema SMS.");
    }
    if (!perfil.activo) {
      await sb.auth.signOut();
      throw new Error("Cuenta desactivada. Contacte al Administrador.");
    }
    return { ...perfil, area_nombre: perfil.areas?.nombre || "" };
  },

  async demoQuickSwitch(userId) {
    if (!this.isDemoMode()) return null;
    const db = loadDemoDB();
    const user = db.perfiles.find((p) => p.id === userId && p.activo);
    if (!user) throw new Error("Usuario demo no encontrado.");
    localStorage.setItem(APP_CONFIG.DEMO_SESSION_KEY, user.id);
    return user;
  },

  async logout() {
    if (this.isDemoMode()) {
      localStorage.removeItem(APP_CONFIG.DEMO_SESSION_KEY);
      return;
    }
    const sb = getSupabase();
    await sb.auth.signOut();
  },

  async requestPasswordReset(correo) {
    const emailClean = String(correo || "").trim().toLowerCase();
    if (!emailClean) throw new Error("Ingrese su correo institucional.");

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const exists = db.perfiles.some((p) => p.correo.toLowerCase() === emailClean);
      if (!exists) {
        throw new Error("No se encontró una cuenta registrada con ese correo.");
      }
      return "En Modo Demo las cuentas usan la clave de prueba Iasabel2026*. En Supabase real se enviará un enlace de recuperación a su correo.";
    }

    const sb = getSupabase();
    const { error } = await sb.auth.resetPasswordForEmail(emailClean, {
      redirectTo: window.location.href,
    });
    if (error) throw new Error(error.message);
    return "Se envió un enlace de recuperación a su correo electrónico.";
  },

  // --------------------------------------------------------------------------
  // Catálogos y Perfiles
  // --------------------------------------------------------------------------
  async getCatalogs() {
    if (this.isDemoMode()) {
      const db = loadDemoDB();
      return {
        areas: db.areas,
        tipos_suceso: db.tipos_suceso,
        perfiles: db.perfiles.map(({ password_demo, ...safe }) => safe),
      };
    }

    const sb = getSupabase();
    const [areasRes, tiposRes, perfilesRes] = await Promise.all([
      sb.from("areas").select("*").order("id"),
      sb.from("tipos_suceso").select("*").order("id"),
      sb.from("perfiles").select("*").order("nombre"),
    ]);

    if (areasRes.error) throw areasRes.error;
    if (tiposRes.error) throw tiposRes.error;
    if (perfilesRes.error) throw perfilesRes.error;

    return {
      areas: areasRes.data || [],
      tipos_suceso: tiposRes.data || [],
      perfiles: perfilesRes.data || [],
    };
  },

  // --------------------------------------------------------------------------
  // MÓDULO 2: Reportes de Sucesos (con RLS por rol)
  // --------------------------------------------------------------------------
  async getReportes(currentUser) {
    if (this.isDemoMode()) {
      const db = loadDemoDB();
      // Simulación estricta de RLS (P-07)
      let visibles = db.reportes;
      if (currentUser.rol === "reportante") {
        visibles = db.reportes.filter((r) => r.reportante_id === currentUser.id);
      } else if (currentUser.rol === "responsable") {
        const misReporteIds = new Set(
          db.acciones_correctivas
            .filter((a) => a.responsable_id === currentUser.id)
            .map((a) => a.reporte_id)
        );
        visibles = db.reportes.filter(
          (r) => r.reportante_id === currentUser.id || misReporteIds.has(r.id)
        );
      }
      return visibles
        .map((r) => enrichDemoReport(db, r, currentUser))
        .sort((a, b) => new Date(b.fecha_hora) - new Date(a.fecha_hora));
    }

    const sb = getSupabase();
    const { data: reportes, error } = await sb
      .from("v_reportes_detalle")
      .select("*")
      .order("fecha_hora", { ascending: false });
    if (error) throw error;

    const reporteIds = (reportes || []).map((r) => r.id);
    if (reporteIds.length === 0) return [];

    const [accionesRes, evidenciasRes, perfilesRes] = await Promise.all([
      sb.from("acciones_correctivas").select("*").in("reporte_id", reporteIds).order("creado_en", { ascending: false }),
      sb.from("evidencias").select("*").in("reporte_id", reporteIds),
      sb.from("perfiles").select("id, nombre, correo"),
    ]);

    const perfilesMap = new Map((perfilesRes.data || []).map((p) => [p.id, p]));
    const accionesList = accionesRes.data || [];
    const accionIds = accionesList.map((a) => a.id);

    let evAcciones = [];
    if (accionIds.length > 0) {
      const { data: ea } = await sb.from("evidencias").select("*").in("accion_id", accionIds);
      evAcciones = ea || [];
    }

    const allEvidencias = [...(evidenciasRes.data || []), ...evAcciones];
    // Generar URLs firmadas para el bucket privado
    const urlMap = new Map();
    for (const ev of allEvidencias) {
      if (ev.ruta_storage) {
        const { data: signed } = await sb.storage
          .from(APP_CONFIG.STORAGE_BUCKET)
          .createSignedUrl(ev.ruta_storage, 3600);
        if (signed?.signedUrl) urlMap.set(ev.id, signed.signedUrl);
      }
    }

    return reportes.map((r) => {
      const accionesRep = accionesList
        .filter((a) => a.reporte_id === r.id)
        .map((a) => {
          const resp = perfilesMap.get(a.responsable_id);
          return {
            ...a,
            responsable_nombre: resp ? resp.nombre : "Sin asignar",
            responsable_correo: resp ? resp.correo : "",
            evidencias: evAcciones
              .filter((ev) => ev.accion_id === a.id)
              .map((ev) => ({ ...ev, url: urlMap.get(ev.id) || "" })),
          };
        });

      return {
        ...r,
        evaluacion: r.evaluacion_id
          ? {
              id: r.evaluacion_id,
              reporte_id: r.id,
              probabilidad: r.probabilidad,
              severidad: r.severidad,
              indice_riesgo: r.indice_riesgo,
              tolerabilidad: r.tolerabilidad,
              justificacion: r.evaluacion_justificacion,
              fecha_evaluacion: r.fecha_evaluacion,
              evaluador_nombre: r.evaluador_nombre,
            }
          : null,
        acciones: accionesRep,
        evidencias: (evidenciasRes.data || [])
          .filter((ev) => ev.reporte_id === r.id && !ev.accion_id)
          .map((ev) => ({ ...ev, url: urlMap.get(ev.id) || "" })),
      };
    });
  },

  async createReporte(currentUser, payload, files = []) {
    if (!["reportante", "oficial_sms", "responsable", "administrador"].includes(currentUser.rol)) {
      throw new Error("Su rol no tiene permiso para registrar reportes.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const fecha = payload.fecha_hora ? new Date(payload.fecha_hora) : new Date();
      const anio = fecha.getFullYear();
      db.secuencia[anio] = (db.secuencia[anio] || 0) + 1;
      const codigo = `SMS-${anio}-${String(db.secuencia[anio]).padStart(4, "0")}`;

      const nuevo = {
        id: uid("rep"),
        codigo,
        fecha_hora: fecha.toISOString(),
        area_id: Number(payload.area_id),
        tipo_suceso_id: Number(payload.tipo_suceso_id),
        ubicacion_especifica: (payload.ubicacion_especifica || "").trim(),
        descripcion: payload.descripcion.trim(),
        reportante_id: currentUser.id,
        es_confidencial: Boolean(payload.es_confidencial),
        estado: "abierto",
        notas_cierre: null,
        cerrado_por: null,
        cerrado_en: null,
        creado_en: new Date().toISOString(),
        actualizado_en: new Date().toISOString(),
      };

      db.reportes.unshift(nuevo);
      pushDemoAudit(db, currentUser, "reportes", nuevo.id, "INSERT", null, nuevo);

      for (const file of files) {
        const dataUrl = await readFileAsDataURL(file);
        db.evidencias.push({
          id: uid("ev"),
          reporte_id: nuevo.id,
          accion_id: null,
          nombre_archivo: file.name,
          ruta_storage: `demo/${nuevo.codigo}/${file.name}`,
          url: dataUrl,
          tipo_mime: file.type,
          tamano_bytes: file.size,
          subido_por: currentUser.id,
          creado_en: new Date().toISOString(),
        });
      }

      // Notificación automática a todos los Oficiales SMS (RF-07 / P-06)
      const areaNombre = db.areas.find((a) => a.id === nuevo.area_id)?.nombre || "";
      const tipoNombre = db.tipos_suceso.find((t) => t.id === nuevo.tipo_suceso_id)?.nombre || "";
      const oficiales = db.perfiles.filter((p) => p.rol === "oficial_sms" && p.activo);
      for (const ofi of oficiales) {
        pushDemoNotification(db, {
          destinatario_id: ofi.id,
          destinatario_correo: ofi.correo,
          asunto: `Nuevo reporte registrado: ${nuevo.codigo}`,
          mensaje: `Se registró un suceso (${tipoNombre}) en ${areaNombre}. ${
            nuevo.es_confidencial ? "[Reporte Confidencial] " : ""
          }Descripción: ${nuevo.descripcion.slice(0, 140)}`,
          tipo_evento: "nuevo_reporte",
          reporte_id: nuevo.id,
        });
      }

      saveDemoDB(db);
      return enrichDemoReport(db, nuevo, currentUser);
    }

    const sb = getSupabase();
    const { data: nuevo, error } = await sb
      .from("reportes")
      .insert({
        codigo: "",
        fecha_hora: payload.fecha_hora ? new Date(payload.fecha_hora).toISOString() : new Date().toISOString(),
        area_id: Number(payload.area_id),
        tipo_suceso_id: Number(payload.tipo_suceso_id),
        ubicacion_especifica: (payload.ubicacion_especifica || "").trim(),
        descripcion: payload.descripcion.trim(),
        reportante_id: currentUser.id,
        es_confidencial: Boolean(payload.es_confidencial),
      })
      .select()
      .single();

    if (error) throw error;

    // Subir evidencias al bucket privado
    for (const file of files) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `reportes/${nuevo.id}/${Date.now()}_${safeName}`;
      const { error: upErr } = await sb.storage
        .from(APP_CONFIG.STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
      if (upErr) {
        console.error("Error subiendo evidencia a Storage:", upErr);
        throw new Error(`El reporte ${nuevo.codigo} se guardó, pero falló la subida de "${file.name}": ${upErr.message}`);
      }
      const { error: evErr } = await sb.from("evidencias").insert({
        reporte_id: nuevo.id,
        nombre_archivo: file.name,
        ruta_storage: path,
        tipo_mime: file.type || "image/jpeg",
        tamano_bytes: file.size,
        subido_por: currentUser.id,
      });
      if (evErr) {
        console.error("Error registrando metadatos de evidencia:", evErr);
      }
    }

    // Disparar notificaciones por Edge Function a los Oficiales SMS
    const { data: oficiales } = await sb
      .from("perfiles")
      .select("id, correo")
      .eq("rol", "oficial_sms")
      .eq("activo", true);

    for (const ofi of oficiales || []) {
      await this.dispatchNotification({
        destinatario_id: ofi.id,
        destinatario_correo: ofi.correo,
        asunto: `Nuevo reporte registrado: ${nuevo.codigo}`,
        mensaje: `Se recibió el reporte ${nuevo.codigo} para evaluación de riesgo según la Matriz OACI.`,
        tipo_evento: "nuevo_reporte",
        reporte_id: nuevo.id,
        codigo_reporte: nuevo.codigo,
      });
    }

    return nuevo;
  },

  // --------------------------------------------------------------------------
  // MÓDULO 3: Evaluación de Riesgos (Matriz OACI Doc 9859)
  // --------------------------------------------------------------------------
  async saveEvaluacionRiesgo(currentUser, { reporte_id, probabilidad, severidad, justificacion }) {
    if (!["oficial_sms", "administrador"].includes(currentUser.rol)) {
      throw new Error("Solo el Oficial de Seguridad Operacional puede evaluar riesgos.");
    }

    const calc = calcularRiesgoOACI(probabilidad, severidad);

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const rep = db.reportes.find((r) => r.id === reporte_id);
      if (!rep) throw new Error("Reporte no encontrado.");

      const existingIdx = db.evaluaciones_riesgo.findIndex((e) => e.reporte_id === reporte_id);
      let savedEval;

      if (existingIdx >= 0) {
        const before = structuredClone(db.evaluaciones_riesgo[existingIdx]);
        savedEval = {
          ...before,
          probabilidad: calc.probabilidad,
          severidad: calc.severidad,
          indice_riesgo: calc.indice_riesgo,
          tolerabilidad: calc.tolerabilidad,
          justificacion: (justificacion || "").trim(),
          evaluador_id: currentUser.id,
          actualizado_en: new Date().toISOString(),
        };
        db.evaluaciones_riesgo[existingIdx] = savedEval;
        // Prueba P-08: registrar modificación de severidad/probabilidad en auditoría
        pushDemoAudit(db, currentUser, "evaluaciones_riesgo", savedEval.id, "UPDATE", before, savedEval);
      } else {
        savedEval = {
          id: uid("eval"),
          reporte_id,
          probabilidad: calc.probabilidad,
          severidad: calc.severidad,
          indice_riesgo: calc.indice_riesgo,
          tolerabilidad: calc.tolerabilidad,
          justificacion: (justificacion || "").trim(),
          evaluador_id: currentUser.id,
          fecha_evaluacion: new Date().toISOString(),
          actualizado_en: new Date().toISOString(),
        };
        db.evaluaciones_riesgo.push(savedEval);
        pushDemoAudit(db, currentUser, "evaluaciones_riesgo", savedEval.id, "INSERT", null, savedEval);
      }

      // Transición automática de estado: abierto -> en_evaluacion
      if (rep.estado === "abierto") {
        const repBefore = structuredClone(rep);
        rep.estado = "en_evaluacion";
        rep.actualizado_en = new Date().toISOString();
        pushDemoAudit(db, currentUser, "reportes", rep.id, "UPDATE", repBefore, rep);

        const repUser = db.perfiles.find((p) => p.id === rep.reportante_id);
        if (repUser) {
          pushDemoNotification(db, {
            destinatario_id: repUser.id,
            destinatario_correo: repUser.correo,
            asunto: `Actualización de su reporte ${rep.codigo}: En evaluación`,
            mensaje: `Su reporte ${rep.codigo} fue evaluado con índice de riesgo ${calc.indice_riesgo} (${calc.tolerabilidad}) y se encuentra en evaluación.`,
            tipo_evento: "cambio_estado",
            reporte_id: rep.id,
          });
        }
      }

      saveDemoDB(db);
      return savedEval;
    }

    const sb = getSupabase();
    const { data: existing } = await sb
      .from("evaluaciones_riesgo")
      .select("id")
      .eq("reporte_id", reporte_id)
      .maybeSingle();

    let saved;
    if (existing) {
      const { data, error } = await sb
        .from("evaluaciones_riesgo")
        .update({
          probabilidad: calc.probabilidad,
          severidad: calc.severidad,
          indice_riesgo: calc.indice_riesgo,
          tolerabilidad: calc.tolerabilidad,
          justificacion: (justificacion || "").trim(),
          evaluador_id: currentUser.id,
        })
        .eq("id", existing.id)
        .select()
        .single();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await sb
        .from("evaluaciones_riesgo")
        .insert({
          reporte_id,
          probabilidad: calc.probabilidad,
          severidad: calc.severidad,
          indice_riesgo: calc.indice_riesgo,
          tolerabilidad: calc.tolerabilidad,
          justificacion: (justificacion || "").trim(),
          evaluador_id: currentUser.id,
        })
        .select()
        .single();
      if (error) throw error;
      saved = data;
    }

    return saved;
  },

  // --------------------------------------------------------------------------
  // MÓDULO 4: Acciones Correctivas y Preventivas + Cierre de Casos
  // --------------------------------------------------------------------------
  async createAccionCorrectiva(currentUser, { reporte_id, tipo_accion, descripcion, responsable_id, fecha_limite }) {
    if (!["oficial_sms", "administrador"].includes(currentUser.rol)) {
      throw new Error("Solo el Oficial de Seguridad Operacional puede asignar acciones.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const rep = db.reportes.find((r) => r.id === reporte_id);
      if (!rep) throw new Error("Reporte no encontrado.");

      const nueva = {
        id: uid("acc"),
        reporte_id,
        tipo_accion: tipo_accion || "Correctiva",
        descripcion: descripcion.trim(),
        responsable_id,
        fecha_limite,
        estado: "pendiente",
        avance_notas: "",
        fecha_cierre: null,
        creado_por: currentUser.id,
        creado_en: new Date().toISOString(),
        actualizado_en: new Date().toISOString(),
      };
      db.acciones_correctivas.unshift(nueva);
      pushDemoAudit(db, currentUser, "acciones_correctivas", nueva.id, "INSERT", null, nueva);

      // Transición automática de estado -> en_mitigacion (Prueba P-05)
      if (rep.estado === "abierto" || rep.estado === "en_evaluacion") {
        const repBefore = structuredClone(rep);
        rep.estado = "en_mitigacion";
        rep.actualizado_en = new Date().toISOString();
        pushDemoAudit(db, currentUser, "reportes", rep.id, "UPDATE", repBefore, rep);
      }

      // Notificar al responsable (Prueba P-06)
      const respUser = db.perfiles.find((p) => p.id === responsable_id);
      if (respUser) {
        pushDemoNotification(db, {
          destinatario_id: respUser.id,
          destinatario_correo: respUser.correo,
          asunto: `Acción ${nueva.tipo_accion.toLowerCase()} asignada en ${rep.codigo}`,
          mensaje: `Se le ha asignado la siguiente acción para el caso ${rep.codigo}: "${nueva.descripcion}". Fecha límite: ${fecha_limite}.`,
          tipo_evento: "accion_asignada",
          reporte_id: rep.id,
          accion_id: nueva.id,
        });
      }

      // Notificar al reportante cambio de estado
      const repUser = db.perfiles.find((p) => p.id === rep.reportante_id);
      if (repUser) {
        pushDemoNotification(db, {
          destinatario_id: repUser.id,
          destinatario_correo: repUser.correo,
          asunto: `Su reporte ${rep.codigo} pasó a En mitigación`,
          mensaje: `Se asignaron medidas correctivas para atender su reporte ${rep.codigo}.`,
          tipo_evento: "cambio_estado",
          reporte_id: rep.id,
        });
      }

      saveDemoDB(db);
      return nueva;
    }

    const sb = getSupabase();
    const { data: nueva, error } = await sb
      .from("acciones_correctivas")
      .insert({
        reporte_id,
        tipo_accion: tipo_accion || "Correctiva",
        descripcion: descripcion.trim(),
        responsable_id,
        fecha_limite,
        creado_por: currentUser.id,
      })
      .select()
      .single();
    if (error) throw error;

    const [{ data: rep }, { data: resp }] = await Promise.all([
      sb.from("reportes").select("codigo").eq("id", reporte_id).single(),
      sb.from("perfiles").select("id, correo").eq("id", responsable_id).single(),
    ]);

    if (resp) {
      await this.dispatchNotification({
        destinatario_id: resp.id,
        destinatario_correo: resp.correo,
        asunto: `Acción ${nueva.tipo_accion.toLowerCase()} asignada (${rep?.codigo || ""})`,
        mensaje: `Se le asignó la acción: "${nueva.descripcion}". Fecha límite: ${fecha_limite}.`,
        tipo_evento: "accion_asignada",
        reporte_id,
        accion_id: nueva.id,
        codigo_reporte: rep?.codigo,
      });
    }

    return nueva;
  },

  async updateAccionCorrectiva(currentUser, accionId, { estado, avance_notas }, files = []) {
    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const idx = db.acciones_correctivas.findIndex((a) => a.id === accionId);
      if (idx < 0) throw new Error("Acción no encontrada.");
      const accion = db.acciones_correctivas[idx];

      const permitido =
        ["oficial_sms", "administrador"].includes(currentUser.rol) ||
        accion.responsable_id === currentUser.id;
      if (!permitido) {
        throw new Error("No tiene permisos para actualizar esta acción.");
      }

      const before = structuredClone(accion);
      accion.estado = estado;
      accion.avance_notas = (avance_notas || "").trim();
      accion.fecha_cierre = estado === "cumplida" ? new Date().toISOString() : null;
      accion.actualizado_en = new Date().toISOString();

      pushDemoAudit(db, currentUser, "acciones_correctivas", accion.id, "UPDATE", before, accion);

      for (const file of files) {
        const dataUrl = await readFileAsDataURL(file);
        db.evidencias.push({
          id: uid("ev"),
          reporte_id: accion.reporte_id,
          accion_id: accion.id,
          nombre_archivo: file.name,
          ruta_storage: `demo/acciones/${accion.id}/${file.name}`,
          url: dataUrl,
          tipo_mime: file.type,
          tamano_bytes: file.size,
          subido_por: currentUser.id,
          creado_en: new Date().toISOString(),
        });
      }

      if (estado === "cumplida") {
        const rep = db.reportes.find((r) => r.id === accion.reporte_id);
        const oficiales = db.perfiles.filter((p) => p.rol === "oficial_sms" && p.activo);
        for (const ofi of oficiales) {
          pushDemoNotification(db, {
            destinatario_id: ofi.id,
            destinatario_correo: ofi.correo,
            asunto: `Acción cumplida en ${rep ? rep.codigo : "reporte"}`,
            mensaje: `${currentUser.nombre} marcó como cumplida la acción "${accion.descripcion.slice(0, 100)}" y cargó su soporte para verificación de cierre.`,
            tipo_evento: "accion_cumplida",
            reporte_id: accion.reporte_id,
            accion_id: accion.id,
          });
        }
      }

      saveDemoDB(db);
      return accion;
    }

    const sb = getSupabase();
    const { data: updated, error } = await sb
      .from("acciones_correctivas")
      .update({
        estado,
        avance_notas: (avance_notas || "").trim(),
      })
      .eq("id", accionId)
      .select()
      .single();
    if (error) throw error;

    for (const file of files) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `acciones/${accionId}/${Date.now()}_${safeName}`;
      const { error: upErr } = await sb.storage
        .from(APP_CONFIG.STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
      if (upErr) {
        console.error("Error subiendo evidencia de acción:", upErr);
        throw new Error(`Error subiendo soporte "${file.name}": ${upErr.message}`);
      }
      await sb.from("evidencias").insert({
        reporte_id: updated.reporte_id,
        accion_id: accionId,
        nombre_archivo: file.name,
        ruta_storage: path,
        tipo_mime: file.type || "image/jpeg",
        tamano_bytes: file.size,
        subido_por: currentUser.id,
      });
    }

    return updated;
  },

  async closeReporte(currentUser, reporteId, notasCierre) {
    if (!["oficial_sms", "administrador"].includes(currentUser.rol)) {
      throw new Error("Solo el Oficial de Seguridad Operacional puede cerrar casos.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const rep = db.reportes.find((r) => r.id === reporteId);
      if (!rep) throw new Error("Reporte no encontrado.");

      const evalObj = db.evaluaciones_riesgo.find((e) => e.reporte_id === reporteId);
      if (!evalObj) {
        throw new Error("Debe evaluar el riesgo en la Matriz OACI antes de cerrar el caso.");
      }

      const acciones = db.acciones_correctivas.filter((a) => a.reporte_id === reporteId);
      const pendientes = acciones.filter((a) => a.estado !== "cumplida");
      if (pendientes.length > 0) {
        throw new Error(`No se puede cerrar el caso: hay ${pendientes.length} acción(es) sin cumplir.`);
      }
      if (evalObj.tolerabilidad !== "Aceptable" && acciones.length === 0) {
        throw new Error("Los riesgos Tolerables o Intolerables requieren al menos una acción correctiva cumplida antes del cierre.");
      }

      const before = structuredClone(rep);
      rep.estado = "cerrado";
      rep.notas_cierre = (notasCierre || "").trim() || "Caso verificado y cerrado por Seguridad Operacional.";
      rep.cerrado_por = currentUser.id;
      rep.cerrado_en = new Date().toISOString();
      rep.actualizado_en = new Date().toISOString();

      pushDemoAudit(db, currentUser, "reportes", rep.id, "UPDATE", before, rep);

      const repUser = db.perfiles.find((p) => p.id === rep.reportante_id);
      if (repUser) {
        pushDemoNotification(db, {
          destinatario_id: repUser.id,
          destinatario_correo: repUser.correo,
          asunto: `Caso cerrado: ${rep.codigo}`,
          mensaje: `Su reporte ${rep.codigo} ha sido verificado y cerrado. Notas: ${rep.notas_cierre}`,
          tipo_evento: "cambio_estado",
          reporte_id: rep.id,
        });
      }

      saveDemoDB(db);
      return rep;
    }

    const sb = getSupabase();
    const { data, error } = await sb
      .from("reportes")
      .update({
        estado: "cerrado",
        notas_cierre: (notasCierre || "").trim() || "Caso cerrado por Seguridad Operacional.",
        cerrado_por: currentUser.id,
        cerrado_en: new Date().toISOString(),
      })
      .eq("id", reporteId)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // --------------------------------------------------------------------------
  // MÓDULO 5: Notificaciones
  // --------------------------------------------------------------------------
  async dispatchNotification(payload) {
    if (this.isDemoMode()) return;
    const sb = getSupabase();
    try {
      const { error } = await sb.functions.invoke("enviar-notificacion", { body: payload });
      if (error) throw error;
    } catch {
      // Respaldo: guardar al menos el registro en tabla notificaciones
      await sb.from("notificaciones").insert({
        destinatario_id: payload.destinatario_id || null,
        destinatario_correo: payload.destinatario_correo,
        asunto: payload.asunto,
        mensaje: payload.mensaje,
        tipo_evento: payload.tipo_evento || "sistema",
        reporte_id: payload.reporte_id || null,
        accion_id: payload.accion_id || null,
        enviado_correo: false,
      });
    }
  },

  async getNotificaciones(currentUser) {
    if (this.isDemoMode()) {
      const db = loadDemoDB();
      if (["oficial_sms", "administrador"].includes(currentUser.rol)) {
        return db.notificaciones;
      }
      return db.notificaciones.filter((n) => n.destinatario_id === currentUser.id);
    }

    const sb = getSupabase();
    const { data, error } = await sb
      .from("notificaciones")
      .select("*")
      .order("fecha_envio", { ascending: false })
      .limit(100);
    if (error) throw error;
    return data || [];
  },

  async markNotificationRead(id) {
    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const item = db.notificaciones.find((n) => n.id === id);
      if (item) {
        item.leida = true;
        saveDemoDB(db);
      }
      return;
    }
    const sb = getSupabase();
    await sb.from("notificaciones").update({ leida: true }).eq("id", id);
  },

  // --------------------------------------------------------------------------
  // MÓDULO 7: Auditoría
  // --------------------------------------------------------------------------
  async getAuditoria(currentUser) {
    if (!["oficial_sms", "gerencia", "administrador"].includes(currentUser.rol)) {
      return [];
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      return db.auditoria;
    }

    const sb = getSupabase();
    const { data, error } = await sb
      .from("auditoria")
      .select("*")
      .order("fecha", { ascending: false })
      .limit(200);
    if (error) throw error;
    return data || [];
  },

  // --------------------------------------------------------------------------
  // MÓDULO ADMIN (RF-11): Usuarios, Roles, Áreas y Tipos de Suceso
  // --------------------------------------------------------------------------
  async createUser(currentUser, payload) {
    if (currentUser.rol !== "administrador") {
      throw new Error("Solo el Administrador puede crear usuarios.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const emailClean = payload.correo.trim().toLowerCase();
      if (db.perfiles.some((p) => p.correo.toLowerCase() === emailClean)) {
        throw new Error("Ya existe un usuario con ese correo.");
      }
      const nuevo = {
        id: uid("u"),
        nombre: payload.nombre.trim(),
        cargo: payload.cargo.trim() || "Personal Operativo",
        area_id: payload.area_id ? Number(payload.area_id) : null,
        correo: emailClean,
        password_demo: payload.password || "Iasabel2026*",
        rol: payload.rol,
        activo: true,
      };
      db.perfiles.push(nuevo);
      pushDemoAudit(db, currentUser, "perfiles", nuevo.id, "INSERT", null, {
        nombre: nuevo.nombre,
        correo: nuevo.correo,
        rol: nuevo.rol,
      });
      saveDemoDB(db);
      return nuevo;
    }

    const sb = getSupabase();
    const { data, error } = await sb.functions.invoke("admin-users", { body: payload });
    if (error) throw new Error(error.message || "Error al crear usuario en Edge Function admin-users.");
    if (data?.error) throw new Error(data.error);
    return data.perfil;
  },

  async updateUserProfile(currentUser, userId, updates) {
    if (currentUser.rol !== "administrador") {
      throw new Error("Solo el Administrador puede modificar usuarios.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const idx = db.perfiles.findIndex((p) => p.id === userId);
      if (idx < 0) throw new Error("Usuario no encontrado.");
      const before = structuredClone(db.perfiles[idx]);
      db.perfiles[idx] = { ...db.perfiles[idx], ...updates };
      pushDemoAudit(db, currentUser, "perfiles", userId, "UPDATE", { rol: before.rol, activo: before.activo }, {
        rol: db.perfiles[idx].rol,
        activo: db.perfiles[idx].activo,
      });
      saveDemoDB(db);
      return db.perfiles[idx];
    }

    const sb = getSupabase();
    const { data, error } = await sb
      .from("perfiles")
      .update(updates)
      .eq("id", userId)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async createCatalogItem(currentUser, tabla, { nombre, descripcion }) {
    if (currentUser.rol !== "administrador") {
      throw new Error("Solo el Administrador puede editar catálogos.");
    }

    if (this.isDemoMode()) {
      const db = loadDemoDB();
      const list = db[tabla];
      const nextId = list.reduce((m, i) => Math.max(m, i.id), 0) + 1;
      const item =
        tabla === "areas"
          ? { id: nextId, nombre: nombre.trim(), descripcion: descripcion.trim(), activa: true }
          : { id: nextId, nombre: nombre.trim(), descripcion: descripcion.trim(), activo: true };
      list.push(item);
      saveDemoDB(db);
      return item;
    }

    const sb = getSupabase();
    const { data, error } = await sb
      .from(tabla)
      .insert({ nombre: nombre.trim(), descripcion: descripcion.trim() })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
