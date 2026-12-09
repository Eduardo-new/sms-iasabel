// ============================================================================
// SMS IASABEL - Matriz de Evaluación de Riesgos OACI (Doc 9859) y Catálogos
// Respeta exactamente la tabla de la página 22 del TEG aprobado.
// ============================================================================

export const PROBABILIDADES = [
  { valor: 5, nombre: "Frecuente", descripcion: "Probable que ocurra muchas veces (ocurre con frecuencia)" },
  { valor: 4, nombre: "Ocasional", descripcion: "Probable que ocurra algunas veces (ha ocurrido con poca frecuencia)" },
  { valor: 3, nombre: "Remoto", descripcion: "Improbable, pero es posible que ocurra (ocurre rara vez)" },
  { valor: 2, nombre: "Improbable", descripcion: "Muy improbable que ocurra (no se conoce que haya ocurrido)" },
  { valor: 1, nombre: "Sumamente improbable", descripcion: "Casi inconcebible que el suceso ocurra" },
];

export const SEVERIDADES = [
  { codigo: "A", nombre: "Catastrófico", descripcion: "Destrucción de equipo, múltiples víctimas mortales" },
  { codigo: "B", nombre: "Peligroso", descripcion: "Reducción importante de márgenes de seguridad, lesiones graves o daños mayores" },
  { codigo: "C", nombre: "Mayor", descripcion: "Reducción significativa de márgenes de seguridad, incidente grave o lesiones" },
  { codigo: "D", nombre: "Menor", descripcion: "Interferencia operacional, limitaciones o incidente menor" },
  { codigo: "E", nombre: "Insignificante", descripcion: "Consecuencias leves sin impacto directo en la seguridad" },
];

// Matriz exacta según página 22 del documento TEG
const MATRIZ_OACI = {
  "5A": "Intolerable", "5B": "Intolerable", "5C": "Intolerable", "5D": "Tolerable", "5E": "Tolerable",
  "4A": "Intolerable", "4B": "Intolerable", "4C": "Tolerable",   "4D": "Tolerable", "4E": "Tolerable",
  "3A": "Intolerable", "3B": "Tolerable",   "3C": "Tolerable",   "3D": "Tolerable", "3E": "Aceptable",
  "2A": "Tolerable",   "2B": "Tolerable",   "2C": "Tolerable",   "2D": "Aceptable", "2E": "Aceptable",
  "1A": "Tolerable",   "1B": "Aceptable",   "1C": "Aceptable",   "1D": "Aceptable", "1E": "Aceptable",
};

export function calcularRiesgoOACI(probabilidad, severidad) {
  const p = Number(probabilidad);
  const s = String(severidad || "").toUpperCase();
  const indice = `${p}${s}`;
  const tolerabilidad = MATRIZ_OACI[indice];
  if (!tolerabilidad) {
    throw new Error(`Combinación inválida en la Matriz OACI: ${indice}`);
  }
  return {
    probabilidad: p,
    severidad: s,
    indice_riesgo: indice,
    tolerabilidad,
    criterio: obtenerCriterioTolerabilidad(tolerabilidad),
  };
}

export function obtenerCriterioTolerabilidad(tolerabilidad) {
  switch (tolerabilidad) {
    case "Intolerable":
      return "Inaceptable en las circunstancias actuales. Exige detener la operación o aplicar mitigación inmediata.";
    case "Tolerable":
      return "Aceptable con base en la mitigación del riesgo. Requiere acciones correctivas con responsable y seguimiento.";
    case "Aceptable":
      return "Riesgo aceptable bajo los controles actuales. Puede cerrarse con monitoreo continuo.";
    default:
      return "Pendiente de evaluación por el Oficial de Seguridad Operacional.";
  }
}

export const ROLES_INFO = {
  reportante: {
    label: "Reportante",
    descripcion: "Registrar reportes, adjuntar evidencias y consultar sus propios reportes.",
    color: "#0284c7",
  },
  oficial_sms: {
    label: "Oficial de Seguridad Operacional",
    descripcion: "Revisar todos los reportes, evaluar riesgos, crear acciones correctivas y cerrar casos.",
    color: "#0f766e",
  },
  responsable: {
    label: "Responsable de Acción",
    descripcion: "Consultar acciones asignadas, registrar avances y cargar evidencias de cierre.",
    color: "#b45309",
  },
  gerencia: {
    label: "Gerencia",
    descripcion: "Consultar panel de indicadores (SPI), reportes e historial en modo solo lectura.",
    color: "#4f46e5",
  },
  administrador: {
    label: "Administrador",
    descripcion: "Gestionar usuarios, roles, áreas, tipos de suceso y supervisar el sistema.",
    color: "#1e293b",
  },
};

export const ESTADOS_REPORTE = {
  abierto: { label: "Abierto", badge: "badge-open" },
  en_evaluacion: { label: "En evaluación", badge: "badge-eval" },
  en_mitigacion: { label: "En mitigación", badge: "badge-mitig" },
  cerrado: { label: "Cerrado", badge: "badge-closed" },
};

export const ESTADOS_ACCION = {
  pendiente: { label: "Pendiente", badge: "badge-open" },
  en_progreso: { label: "En progreso", badge: "badge-eval" },
  cumplida: { label: "Cumplida", badge: "badge-ok" },
  vencida: { label: "Vencida", badge: "badge-danger" },
};

export function esAccionVencida(accion) {
  if (!accion || accion.estado === "cumplida") return false;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const limite = new Date(`${accion.fecha_limite}T00:00:00`);
  return limite < hoy;
}

export function estadoVisualAccion(accion) {
  if (esAccionVencida(accion)) return "vencida";
  return accion.estado;
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-VE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr.includes("T") ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("es-VE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function escapeHTML(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
