// ============================================================================
// SMS IASABEL - Módulo 7: Exportación a Excel (SheetJS) y PDF (jsPDF) — INAC
// Cumple RF-10, HU-09 y Prueba P-10
// ============================================================================

import { APP_CONFIG } from "./config.js";
import { ESTADOS_REPORTE, estadoVisualAccion, formatDate, formatDateTime } from "./oaci.js";
import { calcularMetricasSPI } from "./charts.js";

export function exportHistorialExcel(reportes, auditoria = []) {
  if (!window.XLSX) {
    throw new Error("La librería SheetJS (XLSX) no está disponible.");
  }

  const wb = window.XLSX.utils.book_new();
  const spi = calcularMetricasSPI(reportes);

  // Hoja 1: Reportes filtrados
  const rowsReportes = reportes.map((r) => ({
    "Código": r.codigo,
    "Fecha y Hora": formatDateTime(r.fecha_hora),
    "Área": r.area_nombre,
    "Tipo de Suceso": r.tipo_suceso_nombre,
    "Ubicación Específica": r.ubicacion_especifica || "",
    "Descripción": r.descripcion,
    "Reportante": r.reportante_nombre,
    "Confidencial": r.es_confidencial ? "Sí" : "No",
    "Probabilidad": r.probabilidad || "N/A",
    "Severidad": r.severidad || "N/A",
    "Índice OACI": r.indice_riesgo || "Sin evaluar",
    "Tolerabilidad": r.tolerabilidad || "Sin evaluar",
    "Estado": ESTADOS_REPORTE[r.estado]?.label || r.estado,
    "Fecha de Cierre": formatDateTime(r.cerrado_en),
  }));
  const wsRep = window.XLSX.utils.json_to_sheet(
    rowsReportes.length ? rowsReportes : [{ Mensaje: "Sin reportes con los filtros seleccionados" }]
  );
  window.XLSX.utils.book_append_sheet(wb, wsRep, "Reportes_SMS");

  // Hoja 2: Acciones Correctivas y Preventivas
  const rowsAcciones = reportes.flatMap((r) =>
    (r.acciones || []).map((a) => ({
      "Código Reporte": r.codigo,
      "Tipo Acción": a.tipo_accion,
      "Descripción": a.descripcion,
      "Responsable": a.responsable_nombre,
      "Fecha Límite": formatDate(a.fecha_limite),
      "Estado": estadoVisualAccion(a),
      "Notas de Avance": a.avance_notas || "",
      "Fecha Cierre": formatDateTime(a.fecha_cierre),
    }))
  );
  const wsAcc = window.XLSX.utils.json_to_sheet(
    rowsAcciones.length ? rowsAcciones : [{ Mensaje: "Sin acciones correctivas registradas" }]
  );
  window.XLSX.utils.book_append_sheet(wb, wsAcc, "Acciones_Correctivas");

  // Hoja 3: Resumen de Indicadores SPI
  const rowsSPI = [
    { Indicador: "Institución", Valor: APP_CONFIG.INSTITUTION },
    { Indicador: "Aeródromo", Valor: APP_CONFIG.AIRPORT },
    { Indicador: "Referencia Normativa", Valor: APP_CONFIG.NORMATIVE_REF },
    { Indicador: "Total de Reportes Filtrados", Valor: spi.total },
    { Indicador: "Casos Abiertos / En Proceso", Valor: spi.abiertos },
    { Indicador: "Casos Cerrados", Valor: spi.cerrados },
    { Indicador: "Riesgos Intolerables Activos", Valor: spi.intolerablesActivos },
    { Indicador: "Total de Acciones Correctivas", Valor: spi.totalAcciones },
    { Indicador: "Acciones Vencidas", Valor: spi.vencidas },
    { Indicador: "% Acciones Cerradas a Tiempo", Valor: spi.porcentajeATiempo === null ? "N/A" : `${spi.porcentajeATiempo}%` },
  ];
  const wsSPI = window.XLSX.utils.json_to_sheet(rowsSPI);
  window.XLSX.utils.book_append_sheet(wb, wsSPI, "Indicadores_SPI");

  // Hoja 4: Auditoría (si el rol tiene acceso)
  if (auditoria && auditoria.length > 0) {
    const rowsAudit = auditoria.slice(0, 200).map((a) => ({
      "Fecha": formatDateTime(a.fecha),
      "Tabla": a.tabla_afectada,
      "ID Registro": a.registro_id,
      "Acción": a.accion,
      "Usuario": a.usuario_correo || a.usuario_id || "Sistema",
      "Valor Anterior": a.valores_anteriores ? JSON.stringify(a.valores_anteriores) : "",
      "Valor Nuevo": a.valores_nuevos ? JSON.stringify(a.valores_nuevos) : "",
    }));
    const wsAudit = window.XLSX.utils.json_to_sheet(rowsAudit);
    window.XLSX.utils.book_append_sheet(wb, wsAudit, "Auditoria");
  }

  const stamp = new Date().toISOString().slice(0, 10);
  window.XLSX.writeFile(wb, `SMS_IASABEL_Reporte_INAC_${stamp}.xlsx`);
}

let cachedLogoDataUrl = null;

async function getLogoDataUrl() {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const resp = await fetch("assets/logo-aijl.png");
    if (!resp.ok) return null;
    const blob = await resp.blob();
    cachedLogoDataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

export async function exportHistorialPDF(reportes, tituloInforme = "Informe de Gestión de Seguridad Operacional (SMS)") {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    throw new Error("La librería jsPDF no está disponible.");
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const spi = calcularMetricasSPI(reportes);
  const logoData = await getLogoDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();

  // Encabezado Institucional AIJL / IASABEL (colores oficiales aijlgob.com)
  doc.setFillColor(30, 58, 138); // #1E3A8A
  doc.rect(0, 0, pageWidth, 76, "F");
  doc.setFillColor(245, 158, 11); // #F59E0B franja crepuscular
  doc.rect(0, 76, pageWidth, 4, "F");

  let textX = 36;
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(36, 12, 52, 52, 6, 6, "F");
    doc.addImage(logoData, "PNG", 40, 16, 44, 44);
    textX = 102;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("SMS IASABEL — SISTEMA DE GESTIÓN DE LA SEGURIDAD OPERACIONAL", textX, 30);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(APP_CONFIG.INSTITUTION, textX, 46);
  doc.text(`${APP_CONFIG.AIRPORT}  |  ${APP_CONFIG.NORMATIVE_REF}`, textX, 60);

  // Título y fecha de generación
  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(tituloInforme, 36, 102);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(75, 85, 99);
  doc.text(`Generado el: ${formatDateTime(new Date().toISOString())}  |  Registros incluidos: ${reportes.length}`, 36, 117);

  // Resumen de Indicadores SPI
  doc.autoTable({
    startY: 128,
    margin: { left: 36, right: 36 },
    head: [["Total Reportes", "Activos", "Cerrados", "Intolerables Activos", "Acciones Vencidas", "% Cierre a Tiempo"]],
    body: [[
      spi.total,
      spi.abiertos,
      spi.cerrados,
      spi.intolerablesActivos,
      spi.vencidas,
      spi.porcentajeATiempo === null ? "N/A" : `${spi.porcentajeATiempo}%`,
    ]],
    theme: "grid",
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 8.5, halign: "center" },
    bodyStyles: { fontSize: 9.5, fontStyle: "bold", halign: "center" },
  });

  // Tabla principal de reportes
  const bodyRows = reportes.map((r) => [
    r.codigo,
    formatDate(r.fecha_hora),
    r.area_nombre,
    r.tipo_suceso_nombre,
    r.descripcion.length > 90 ? `${r.descripcion.slice(0, 90)}...` : r.descripcion,
    r.indice_riesgo ? `${r.indice_riesgo} (${r.tolerabilidad})` : "Sin evaluar",
    ESTADOS_REPORTE[r.estado]?.label || r.estado,
  ]);

  doc.autoTable({
    startY: doc.lastAutoTable.finalY + 14,
    margin: { left: 36, right: 36 },
    head: [["Código", "Fecha", "Área", "Tipo", "Descripción", "Riesgo OACI", "Estado"]],
    body: bodyRows.length ? bodyRows : [["—", "—", "Sin registros con los filtros aplicados", "—", "—", "—", "—"]],
    theme: "striped",
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, cellPadding: 5 },
    columnStyles: {
      0: { cellWidth: 82, fontStyle: "bold" },
      1: { cellWidth: 62 },
      2: { cellWidth: 92 },
      3: { cellWidth: 78 },
      4: { cellWidth: 235 },
      5: { cellWidth: 88 },
      6: { cellWidth: 72 },
    },
    didDrawPage: (data) => {
      const pageCount = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Documento de soporte para inspecciones INAC (RAV 5 / RAV 139) — Página ${data.pageNumber} de ${pageCount}`,
        36,
        doc.internal.pageSize.getHeight() - 18
      );
    },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`SMS_IASABEL_Informe_INAC_${stamp}.pdf`);
}
