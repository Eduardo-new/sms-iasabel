// ============================================================================
// SMS IASABEL - Módulo 6: Panel de Indicadores de Rendimiento (SPI) — Chart.js
// ============================================================================

import { esAccionVencida } from "./oaci.js";

const chartInstances = {};

function destroyIfExists(key) {
  if (chartInstances[key]) {
    chartInstances[key].destroy();
    delete chartInstances[key];
  }
}

export function calcularMetricasSPI(reportes) {
  const total = reportes.length;
  const abiertos = reportes.filter((r) => r.estado !== "cerrado").length;
  const cerrados = reportes.filter((r) => r.estado === "cerrado").length;
  const intolerablesActivos = reportes.filter(
    (r) => r.tolerabilidad === "Intolerable" && r.estado !== "cerrado"
  ).length;

  const todasAcciones = reportes.flatMap((r) => r.acciones || []);
  const totalAcciones = todasAcciones.length;
  const vencidas = todasAcciones.filter((a) => esAccionVencida(a)).length;
  const cumplidas = todasAcciones.filter((a) => a.estado === "cumplida");
  const cumplidasATiempo = cumplidas.filter((a) => {
    if (!a.fecha_cierre || !a.fecha_limite) return true;
    const cierre = new Date(a.fecha_cierre);
    const limite = new Date(`${a.fecha_limite}T23:59:59`);
    return cierre <= limite;
  }).length;

  const porcentajeATiempo =
    totalAcciones > 0 ? Math.round((cumplidasATiempo / totalAcciones) * 100) : null;

  // Reportes por mes (últimos 6 meses)
  const mesesMap = new Map();
  const hoy = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("es-VE", { month: "short", year: "2-digit" });
    mesesMap.set(key, { label, count: 0 });
  }
  for (const r of reportes) {
    const d = new Date(r.fecha_hora);
    if (!Number.isNaN(d.getTime())) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (mesesMap.has(key)) {
        mesesMap.get(key).count += 1;
      }
    }
  }

  // Distribución de riesgos OACI
  const riesgos = {
    Intolerable: 0,
    Tolerable: 0,
    Aceptable: 0,
    "Sin evaluar": 0,
  };
  for (const r of reportes) {
    if (r.tolerabilidad && riesgos[r.tolerabilidad] !== undefined) {
      riesgos[r.tolerabilidad] += 1;
    } else {
      riesgos["Sin evaluar"] += 1;
    }
  }

  // Reportes por área
  const porArea = {};
  for (const r of reportes) {
    const k = r.area_nombre || "Sin área";
    porArea[k] = (porArea[k] || 0) + 1;
  }

  // Reportes por tipo de suceso
  const porTipo = {};
  for (const r of reportes) {
    const k = r.tipo_suceso_nombre || "Sin tipo";
    porTipo[k] = (porTipo[k] || 0) + 1;
  }

  return {
    total,
    abiertos,
    cerrados,
    intolerablesActivos,
    totalAcciones,
    vencidas,
    cumplidasCount: cumplidas.length,
    cumplidasATiempo,
    porcentajeATiempo,
    meses: Array.from(mesesMap.values()),
    riesgos,
    porArea,
    porTipo,
  };
}

export function renderSPICharts(reportes) {
  const spi = calcularMetricasSPI(reportes);

  if (!window.Chart) return spi;

  // 1. Gráfico: Reportes por mes
  const ctxMes = document.getElementById("chart-por-mes");
  if (ctxMes) {
    destroyIfExists("mes");
    chartInstances.mes = new window.Chart(ctxMes, {
      type: "line",
      data: {
        labels: spi.meses.map((m) => m.label),
        datasets: [
          {
            label: "Reportes registrados",
            data: spi.meses.map((m) => m.count),
            borderColor: "#1e40af",
            backgroundColor: "rgba(37, 99, 235, 0.14)",
            fill: true,
            tension: 0.3,
            pointRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
      },
    });
  }

  // 2. Gráfico: Distribución por nivel de riesgo OACI
  const ctxRiesgo = document.getElementById("chart-riesgos");
  if (ctxRiesgo) {
    destroyIfExists("riesgos");
    chartInstances.riesgos = new window.Chart(ctxRiesgo, {
      type: "doughnut",
      data: {
        labels: Object.keys(spi.riesgos),
        datasets: [
          {
            data: Object.values(spi.riesgos),
            backgroundColor: ["#dc2626", "#f59e0b", "#16a34a", "#94a3b8"],
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } },
      },
    });
  }

  // 3. Gráfico: Reportes por área del aeródromo
  const ctxAreas = document.getElementById("chart-areas");
  if (ctxAreas) {
    destroyIfExists("areas");
    const areaEntries = Object.entries(spi.porArea).sort((a, b) => b[1] - a[1]);
    chartInstances.areas = new window.Chart(ctxAreas, {
      type: "bar",
      data: {
        labels: areaEntries.map((e) => e[0]),
        datasets: [
          {
            label: "Sucesos",
            data: areaEntries.map((e) => e[1]),
            backgroundColor: "#1e3a8a",
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true, ticks: { stepSize: 1 } } },
      },
    });
  }

  // 4. Gráfico: Reportes por tipo de suceso
  const ctxTipos = document.getElementById("chart-tipos");
  if (ctxTipos) {
    destroyIfExists("tipos");
    const tipoEntries = Object.entries(spi.porTipo);
    chartInstances.tipos = new window.Chart(ctxTipos, {
      type: "bar",
      data: {
        labels: tipoEntries.map((e) => e[0]),
        datasets: [
          {
            label: "Cantidad",
            data: tipoEntries.map((e) => e[1]),
            backgroundColor: ["#1e40af", "#dc2626", "#f59e0b", "#00923f"],
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
      },
    });
  }

  return spi;
}
