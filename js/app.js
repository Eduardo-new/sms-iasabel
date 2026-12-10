// ============================================================================
// SMS IASABEL - Controlador Principal de los 7 Módulos + Administración
// ============================================================================

import { DataService } from "./dataService.js";
import {
  PROBABILIDADES,
  SEVERIDADES,
  ROLES_INFO,
  ESTADOS_REPORTE,
  ESTADOS_ACCION,
  calcularRiesgoOACI,
  esAccionVencida,
  estadoVisualAccion,
  formatDate,
  formatDateTime,
  escapeHTML,
} from "./oaci.js";
import { renderSPICharts } from "./charts.js";
import { exportHistorialExcel, exportHistorialPDF } from "./exports.js";

// Estado reactivo global
const state = {
  user: null,
  activeView: "dashboard",
  catalogs: { areas: [], tipos_suceso: [], perfiles: [] },
  reportes: [],
  notificaciones: [],
  auditoria: [],
  selectedCaseId: null,
  selectedProb: 4,
  selectedSev: "B",
};

// ============================================================================
// Utilidades de UI
// ============================================================================
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 250);
  }, 3800);
}

function openModal(id) {
  document.getElementById(id)?.classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id)?.classList.add("hidden");
}

function setCurrentDateTimeInput(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  input.value = new Date(now - offset).toISOString().slice(0, 16);
}

function renderRiskBadge(indice, tolerabilidad) {
  if (!indice || !tolerabilidad) {
    return `<span class="badge badge-info">Sin evaluar</span>`;
  }
  return `<span class="risk-pill risk-${escapeHTML(tolerabilidad)}">${escapeHTML(indice)} · ${escapeHTML(tolerabilidad)}</span>`;
}

function renderEstadoReporteBadge(estado) {
  const info = ESTADOS_REPORTE[estado] || { label: estado, badge: "badge-info" };
  return `<span class="badge ${info.badge}">${escapeHTML(info.label)}</span>`;
}

function renderEstadoAccionBadge(accion) {
  const st = estadoVisualAccion(accion);
  const info = ESTADOS_ACCION[st] || { label: st, badge: "badge-info" };
  return `<span class="badge ${info.badge}">${escapeHTML(info.label)}</span>`;
}

// ============================================================================
// Inicialización y Autenticación (Módulo 1)
// ============================================================================
function startAviationClock() {
  const loginClock = document.getElementById("aviation-clock");
  const topbarClock = document.getElementById("topbar-clock-text");
  const update = () => {
    const now = new Date();
    const vet = now.toLocaleTimeString("es-VE", {
      timeZone: "America/Caracas",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const utcH = String(now.getUTCHours()).padStart(2, "0");
    const utcM = String(now.getUTCMinutes()).padStart(2, "0");
    const text = `VET ${vet} · UTC ${utcH}:${utcM}Z`;
    if (loginClock) loginClock.textContent = text;
    if (topbarClock) topbarClock.textContent = text;
  };
  update();
  setInterval(update, 15000);
}

function restoreSidebarPreference() {
  const shell = document.getElementById("app-shell");
  if (!shell) return;
  const saved = localStorage.getItem("sms_sidebar_collapsed") === "true";
  shell.classList.toggle("sidebar-collapsed", saved);
}

async function init() {
  bindStaticEvents();
  startAviationClock();
  renderModeIndicators();

  try {
    const user = await DataService.getCurrentUser();
    if (user) {
      await enterApp(user);
    } else {
      showAuthScreen();
    }
  } catch (err) {
    console.error(err);
    showAuthScreen();
  }
}

function renderModeIndicators() {
  const isDemo = DataService.isDemoMode();
  const loginBanner = document.getElementById("mode-banner-login");
  const sidebarBadge = document.getElementById("sidebar-mode-badge");
  const demoBox = document.getElementById("demo-accounts-box");

  if (isDemo) {
    loginBanner.className = "mode-pill demo";
    loginBanner.textContent = "Entorno de Demostración Local";
    sidebarBadge.classList.remove("hidden");
    sidebarBadge.textContent = "⚡ Entorno Demo Local";
    demoBox.classList.remove("hidden");
    renderDemoLoginButtons();
  } else {
    loginBanner.className = "mode-pill auth-secure";
    loginBanner.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
      </svg>
      <span>Acceso Restringido · Personal Autorizado</span>
    `;
    sidebarBadge.classList.add("hidden");
    demoBox.classList.add("hidden");
  }
}

function renderDemoLoginButtons() {
  const list = document.getElementById("demo-accounts-list");
  const accounts = DataService.getDemoAccounts();
  // Mostrar 1 cuenta representativa por cada uno de los 5 roles
  const uniqueByRole = [];
  const seen = new Set();
  for (const acc of accounts) {
    if (!seen.has(acc.rol)) {
      seen.add(acc.rol);
      uniqueByRole.push(acc);
    }
  }

  list.innerHTML = uniqueByRole
    .map((acc) => {
      const roleMeta = ROLES_INFO[acc.rol] || { label: acc.rol };
      return `
        <button type="button" class="demo-acc-btn" data-demo-email="${escapeHTML(acc.correo)}">
          <div>
            <strong>${escapeHTML(roleMeta.label)}</strong>
            <small>${escapeHTML(acc.nombre)} · ${escapeHTML(acc.correo)}</small>
          </div>
          <span class="badge badge-open">Entrar</span>
        </button>
      `;
    })
    .join("");

  list.querySelectorAll(".demo-acc-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.dataset.demoEmail;
      document.getElementById("login-email").value = email;
      document.getElementById("login-password").value = "Iasabel2026*";
      try {
        const user = await DataService.login(email, "Iasabel2026*");
        await enterApp(user);
        showToast(`Sesión iniciada como ${user.nombre}`, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

function showAuthScreen() {
  state.user = null;
  document.getElementById("auth-screen").classList.remove("hidden");
  document.getElementById("app-shell").classList.add("hidden");
  renderModeIndicators();
}

async function enterApp(user, withTransition = false) {
  state.user = user;
  const authScreen = document.getElementById("auth-screen");
  const appShell = document.getElementById("app-shell");

  restoreSidebarPreference();

  if (withTransition && !authScreen.classList.contains("hidden")) {
    authScreen.classList.add("auth-leaving");
    await new Promise((r) => setTimeout(r, 240));
    authScreen.classList.remove("auth-leaving");
  }

  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");
  if (withTransition) {
    appShell.classList.add("app-entering");
    setTimeout(() => appShell.classList.remove("app-entering"), 380);
  }

  // Perfil en sidebar
  const roleInfo = ROLES_INFO[user.rol] || { label: user.rol };
  document.getElementById("user-name").textContent = user.nombre;
  document.getElementById("user-role").textContent = roleInfo.label;
  document.getElementById("user-avatar").textContent = user.nombre
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  // Botón superior "+ Nuevo reporte" (Gerencia es solo lectura)
  const canCreate = ["reportante", "oficial_sms", "responsable", "administrador"].includes(user.rol);
  document.getElementById("btn-top-new-report").classList.toggle("hidden", !canCreate);

  // Selector rápido de roles en Modo Demo
  const switcherBox = document.getElementById("demo-role-switcher");
  if (DataService.isDemoMode()) {
    switcherBox.classList.remove("hidden");
    const select = document.getElementById("quick-role-select");
    const accounts = DataService.getDemoAccounts();
    select.innerHTML = accounts
      .map(
        (a) =>
          `<option value="${escapeHTML(a.id)}" ${a.id === user.id ? "selected" : ""}>${escapeHTML(
            ROLES_INFO[a.rol]?.label || a.rol
          )} — ${escapeHTML(a.nombre)}</option>`
      )
      .join("");
  } else {
    switcherBox.classList.add("hidden");
  }

  await refreshAllData();

  // Vista inicial ideal según el rol del usuario
  const defaultViewByRole = {
    reportante: "reportes",
    responsable: "acciones",
    oficial_sms: "dashboard",
    gerencia: "dashboard",
    administrador: "dashboard",
  };
  switchView(defaultViewByRole[user.rol] || "reportes");
}

async function refreshAllData() {
  const results = await Promise.allSettled([
    DataService.getCatalogs(),
    DataService.getReportes(state.user),
    DataService.getNotificaciones(state.user),
    DataService.getAuditoria(state.user),
  ]);

  if (results[0].status === "fulfilled") {
    state.catalogs = results[0].value;
  } else {
    console.error("Error cargando catálogos:", results[0].reason);
    showToast("Error cargando catálogos: " + (results[0].reason?.message || ""), "error");
  }

  if (results[1].status === "fulfilled") {
    state.reportes = results[1].value;
  } else {
    console.error("Error cargando reportes:", results[1].reason);
    showToast("Error cargando reportes: " + (results[1].reason?.message || ""), "error");
  }

  if (results[2].status === "fulfilled") {
    state.notificaciones = results[2].value;
  }

  if (results[3].status === "fulfilled") {
    state.auditoria = results[3].value;
  }

  populateCatalogSelects();
  renderSidebarNav();
  updateNotificationBadge();
  renderCurrentView();
}

// ============================================================================
// Navegación Dinámica por Rol (RNF-01 / P-07)
// ============================================================================
function getNavItemsForRole(rol) {
  const todasAcciones = state.reportes.flatMap((r) => r.acciones || []);
  const vencidas = todasAcciones.filter((a) => {
    if (rol === "responsable" && a.responsable_id !== state.user.id) return false;
    return esAccionVencida(a);
  }).length;
  const sinEvaluar = state.reportes.filter((r) => r.estado === "abierto").length;
  const noLeidas = state.notificaciones.filter(
    (n) => !n.leida && (n.destinatario_id === state.user.id || ["oficial_sms", "administrador"].includes(rol))
  ).length;

  const items = [];

  if (["oficial_sms", "gerencia", "administrador"].includes(rol)) {
    items.push({ id: "dashboard", icon: "📊", label: "Panel SPI" });
  }
  if (["reportante", "oficial_sms", "responsable", "administrador"].includes(rol)) {
    items.push({ id: "nuevo-reporte", icon: "📝", label: "Nuevo Reporte" });
  }

  items.push({
    id: "reportes",
    icon: "📋",
    label: rol === "reportante" ? "Mis Reportes" : "Reportes y Riesgos",
    badge: ["oficial_sms", "administrador"].includes(rol) && sinEvaluar > 0 ? sinEvaluar : null,
  });

  if (["oficial_sms", "responsable", "gerencia", "administrador"].includes(rol)) {
    items.push({
      id: "acciones",
      icon: "🛠️",
      label: rol === "responsable" ? "Mis Acciones" : "Acciones Correctivas",
      badge: vencidas > 0 ? vencidas : null,
      alert: vencidas > 0,
    });
  }

  items.push({
    id: "notificaciones",
    icon: "🔔",
    label: "Notificaciones",
    badge: noLeidas > 0 ? noLeidas : null,
  });

  if (["oficial_sms", "gerencia", "administrador"].includes(rol)) {
    items.push({ id: "historial", icon: "🗂️", label: "Historial y Auditoría" });
  }

  if (rol === "administrador") {
    items.push({ id: "admin", icon: "⚙️", label: "Administración" });
  }

  return items;
}

function renderSidebarNav() {
  const nav = document.getElementById("sidebar-nav");
  const items = getNavItemsForRole(state.user.rol);
  nav.innerHTML = items
    .map(
      (it) => `
      <button type="button" class="nav-item ${state.activeView === it.id ? "active" : ""}" data-view="${it.id}" title="${escapeHTML(it.label)}">
        <span class="nav-item-left"><span aria-hidden="true">${it.icon}</span><span class="nav-label">${escapeHTML(it.label)}</span></span>
        ${it.badge ? `<span class="nav-pill ${it.alert ? "alert" : ""}">${it.badge}</span>` : ""}
      </button>
    `
    )
    .join("");

  nav.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView(btn.dataset.view);
      closeMobileSidebar();
    });
  });
}

const VIEW_HEADERS = {
  dashboard: ["Panel de Indicadores SPI", "Monitoreo en tiempo real del Sistema de Gestión de Seguridad Operacional"],
  "nuevo-reporte": ["Registrar Reporte de Suceso", "Identificación oportuna de peligros, incidentes y condiciones inseguras"],
  reportes: ["Bandeja de Reportes y Evaluación OACI", "Gestión integral del ciclo SMS: reporte, evaluación, mitigación y cierre"],
  acciones: ["Acciones Correctivas y Preventivas", "Control de cumplimiento, responsables, alertas de vencimiento y evidencias"],
  notificaciones: ["Notificaciones Automáticas", "Historial de avisos enviados por correo electrónico y alertas internas"],
  historial: ["Historial, Auditoría y Exportación INAC", "Trazabilidad completa (RAV 5 / RAV 139) con exportación a Excel y PDF"],
  admin: ["Administración del Sistema", "Gestión de usuarios, roles, áreas del aeródromo y tipos de suceso"],
};

function switchView(viewId) {
  state.activeView = viewId;
  document.querySelectorAll(".view").forEach((el) => el.classList.add("hidden"));
  const target = document.getElementById(`view-${viewId}`);
  if (target) target.classList.remove("hidden");

  const [title, subtitle] = VIEW_HEADERS[viewId] || ["SMS IASABEL", ""];
  document.getElementById("page-title").textContent =
    viewId === "reportes" && state.user.rol === "reportante" ? "Mis Reportes de Seguridad" : title;
  document.getElementById("page-subtitle").textContent = subtitle;

  renderSidebarNav();
  renderCurrentView();
}

function renderCurrentView() {
  switch (state.activeView) {
    case "dashboard":
      renderDashboard();
      break;
    case "nuevo-reporte":
      setCurrentDateTimeInput("rep-fecha");
      break;
    case "reportes":
      renderReportesTable();
      break;
    case "acciones":
      renderAccionesTable();
      break;
    case "notificaciones":
      renderNotificaciones();
      break;
    case "historial":
      renderHistorialTable();
      renderAuditoriaTable();
      break;
    case "admin":
      renderAdminView();
      break;
  }
}

function populateCatalogSelects() {
  const areasActivas = state.catalogs.areas.filter((a) => a.activa !== false);
  const tiposActivos = state.catalogs.tipos_suceso.filter((t) => t.activo !== false);

  const fillSelect = (id, items, placeholder) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML =
      `<option value="">${placeholder}</option>` +
      items.map((i) => `<option value="${i.id}">${escapeHTML(i.nombre)}</option>`).join("");
    if (prev) sel.value = prev;
  };

  fillSelect("rep-area", areasActivas, "— Seleccione un área —");
  fillSelect("rep-tipo", tiposActivos, "— Seleccione tipo de suceso —");
  fillSelect("hist-area", areasActivas, "Todas");
  fillSelect("hist-tipo", tiposActivos, "Todos");
  fillSelect("nu-area", areasActivas, "Sin área específica");
}

function updateNotificationBadge() {
  const unread = state.notificaciones.filter(
    (n) => !n.leida && n.destinatario_id === state.user.id
  ).length;
  const badge = document.getElementById("notif-badge");
  badge.textContent = unread;
  badge.classList.toggle("hidden", unread === 0);
}

// ============================================================================
// VISTA: PANEL DE INDICADORES SPI (Módulo 6)
// ============================================================================
function renderDashboard() {
  const spi = renderSPICharts(state.reportes);

  document.getElementById("kpi-grid").innerHTML = `
    <div class="kpi-card navy">
      <div class="kpi-label">Total de Reportes</div>
      <div class="kpi-value">${spi.total}</div>
      <div class="kpi-foot">${spi.abiertos} activos · ${spi.cerrados} cerrados</div>
    </div>
    <div class="kpi-card danger">
      <div class="kpi-label">Riesgos Intolerables Activos</div>
      <div class="kpi-value">${spi.intolerablesActivos}</div>
      <div class="kpi-foot">Requieren mitigación inmediata</div>
    </div>
    <div class="kpi-card warning">
      <div class="kpi-label">Acciones Vencidas</div>
      <div class="kpi-value">${spi.vencidas}</div>
      <div class="kpi-foot">De ${spi.totalAcciones} acciones registradas</div>
    </div>
    <div class="kpi-card success">
      <div class="kpi-label">Cierre a Tiempo (SPI)</div>
      <div class="kpi-value">${spi.porcentajeATiempo === null ? "—" : `${spi.porcentajeATiempo}%`}</div>
      <div class="kpi-foot">${
        spi.totalAcciones > 0
          ? `${spi.cumplidasATiempo} de ${spi.totalAcciones} cumplidas en plazo`
          : "Sin acciones registradas aún"
      }</div>
    </div>
  `;

  const tbody = document.getElementById("dashboard-recent-tbody");
  const recent = state.reportes.slice(0, 6);
  if (recent.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="muted">Sin reportes registrados en el período. Utilice <strong>+ Nuevo reporte</strong> para registrar el primer suceso operacional.</td></tr>`;
    return;
  }

  tbody.innerHTML = recent
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHTML(r.codigo)}</strong></td>
        <td>${formatDate(r.fecha_hora)}</td>
        <td>${escapeHTML(r.area_nombre)}</td>
        <td>${escapeHTML(r.tipo_suceso_nombre)}</td>
        <td>${renderRiskBadge(r.indice_riesgo, r.tolerabilidad)}</td>
        <td>${renderEstadoReporteBadge(r.estado)}</td>
        <td><button type="button" class="btn btn-outline btn-xs" data-open-case="${escapeHTML(r.id)}">Abrir ficha</button></td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll("[data-open-case]").forEach((btn) => {
    btn.addEventListener("click", () => openCaseModal(btn.dataset.openCase));
  });
}

// ============================================================================
// VISTA: BANDEJA DE REPORTES (Módulos 2 y 3)
// ============================================================================
function renderReportesTable() {
  const q = (document.getElementById("filtro-rep-texto")?.value || "").trim().toLowerCase();
  const est = document.getElementById("filtro-rep-estado")?.value || "";
  const riesgo = document.getElementById("filtro-rep-riesgo")?.value || "";

  const isReportante = state.user.rol === "reportante";
  document.getElementById("reportes-view-title").textContent = isReportante
    ? "Mis Reportes de Seguridad Operacional"
    : "Bandeja de Reportes SMS";
  document.getElementById("reportes-view-sub").textContent = isReportante
    ? "Consulta privada del estado y seguimiento de sus reportes enviados"
    : "Seleccione un caso para evaluar riesgo (Matriz OACI), asignar acciones o cerrar";

  const filtered = state.reportes.filter((r) => {
    if (est && r.estado !== est) return false;
    if (riesgo === "sin_evaluar" && r.tolerabilidad) return false;
    if (riesgo && riesgo !== "sin_evaluar" && r.tolerabilidad !== riesgo) return false;
    if (q) {
      const hay = `${r.codigo} ${r.descripcion} ${r.area_nombre} ${r.tipo_suceso_nombre}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("reportes-tbody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">No se encontraron reportes con los criterios actuales.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((r) => {
      const accTotal = (r.acciones || []).length;
      const accDone = (r.acciones || []).filter((a) => a.estado === "cumplida").length;
      return `
        <tr>
          <td>
            <strong>${escapeHTML(r.codigo)}</strong>
            ${r.es_confidencial ? `<div><span class="badge badge-conf">Confidencial</span></div>` : ""}
          </td>
          <td>${formatDateTime(r.fecha_hora)}</td>
          <td>
            <strong>${escapeHTML(r.area_nombre)}</strong>
            <div class="muted">${escapeHTML(r.tipo_suceso_nombre)}</div>
          </td>
          <td>${escapeHTML(r.reportante_nombre)}</td>
          <td>${renderRiskBadge(r.indice_riesgo, r.tolerabilidad)}</td>
          <td>${renderEstadoReporteBadge(r.estado)}</td>
          <td>${accTotal > 0 ? `${accDone}/${accTotal} cumplidas` : `<span class="muted">Ninguna</span>`}</td>
          <td>
            <button type="button" class="btn btn-primary btn-xs" data-open-case="${escapeHTML(r.id)}">
              ${["oficial_sms", "administrador"].includes(state.user.rol) ? "Gestionar" : "Ver ficha"}
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-open-case]").forEach((btn) => {
    btn.addEventListener("click", () => openCaseModal(btn.dataset.openCase));
  });
}

// ============================================================================
// MODAL: FICHA DEL CASO + MATRIZ OACI INTERACTIVA + ACCIONES + CIERRE
// ============================================================================
function openCaseModal(reporteId) {
  const r = state.reportes.find((item) => item.id === reporteId);
  if (!r) return;

  state.selectedCaseId = r.id;
  state.selectedProb = r.probabilidad || 4;
  state.selectedSev = r.severidad || "B";

  const canManage = ["oficial_sms", "administrador"].includes(state.user.rol);

  document.getElementById("modal-caso-titulo").textContent = `${r.codigo} — ${r.area_nombre} (${r.tipo_suceso_nombre})`;
  document.getElementById("modal-caso-sub").textContent = `Registrado el ${formatDateTime(r.fecha_hora)} · Reportante: ${r.reportante_nombre}`;

  const responsables = state.catalogs.perfiles.filter(
    (p) => p.activo && ["responsable", "oficial_sms", "administrador"].includes(p.rol)
  );

  const evidenciasHtml = (r.evidencias || []).length
    ? `<div class="evidence-gallery">
        ${r.evidencias
          .map((ev) => {
            const isImg = (ev.tipo_mime || "").startsWith("image/") || (ev.url || "").startsWith("data:image/");
            return `
              <a class="evidence-item" href="${escapeHTML(ev.url || "#")}" target="_blank" rel="noopener">
                ${isImg ? `<img src="${escapeHTML(ev.url)}" alt="${escapeHTML(ev.nombre_archivo)}" />` : `<div style="height:90px;display:grid;place-items:center;font-size:28px;">📄</div>`}
                <span>${escapeHTML(ev.nombre_archivo)}</span>
              </a>
            `;
          })
          .join("")}
      </div>`
    : `<p class="muted">Sin evidencias fotográficas adjuntas.</p>`;

  const accionesHtml = (r.acciones || []).length
    ? `<div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Medida</th>
              <th>Responsable</th>
              <th>Límite</th>
              <th>Estado</th>
              <th>Soporte</th>
            </tr>
          </thead>
          <tbody>
            ${r.acciones
              .map((a) => {
                const canUpdateAcc = canManage || a.responsable_id === state.user.id;
                return `
                  <tr>
                    <td><strong>${escapeHTML(a.tipo_accion)}</strong></td>
                    <td>
                      ${escapeHTML(a.descripcion)}
                      ${a.avance_notas ? `<div class="muted">Avance: ${escapeHTML(a.avance_notas)}</div>` : ""}
                    </td>
                    <td>${escapeHTML(a.responsable_nombre)}</td>
                    <td>${formatDate(a.fecha_limite)}</td>
                    <td>${renderEstadoAccionBadge(a)}</td>
                    <td>
                      ${(a.evidencias || []).length} archivo(s)
                      ${
                        canUpdateAcc && r.estado !== "cerrado"
                          ? `<div style="margin-top:4px;"><button type="button" class="btn btn-outline btn-xs" data-edit-accion="${escapeHTML(a.id)}">Actualizar</button></div>`
                          : ""
                      }
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>`
    : `<p class="muted">Aún no se han asignado acciones correctivas o preventivas para este reporte.</p>`;

  const body = document.getElementById("modal-caso-body");
  body.innerHTML = `
    <div class="case-section">
      <div class="meta-grid">
        <div class="meta-item"><small>Estado actual</small>${renderEstadoReporteBadge(r.estado)}</div>
        <div class="meta-item"><small>Nivel de riesgo OACI</small>${renderRiskBadge(r.indice_riesgo, r.tolerabilidad)}</div>
        <div class="meta-item"><small>Ubicación específica</small><strong>${escapeHTML(r.ubicacion_especifica || "No indicada")}</strong></div>
        <div class="meta-item"><small>Confidencialidad</small><strong>${r.es_confidencial ? "Confidencial" : "Estándar"}</strong></div>
      </div>
      <h4>Descripción del suceso</h4>
      <p style="margin:0 0 12px;">${escapeHTML(r.descripcion)}</p>
      <h4>Evidencias del reporte</h4>
      ${evidenciasHtml}
    </div>

    <div class="case-section">
      <h4>Evaluación de Riesgos — Matriz OACI (Doc 9859)</h4>
      ${
        canManage && r.estado !== "cerrado"
          ? `
          <form id="form-eval-riesgo">
            <div class="form-grid-2">
              <div class="form-group">
                <label for="eval-prob">Probabilidad (1–5)</label>
                <select id="eval-prob">
                  ${PROBABILIDADES.map(
                    (p) =>
                      `<option value="${p.valor}" ${p.valor === state.selectedProb ? "selected" : ""}>${p.valor} — ${escapeHTML(p.nombre)}</option>`
                  ).join("")}
                </select>
              </div>
              <div class="form-group">
                <label for="eval-sev">Severidad (A–E)</label>
                <select id="eval-sev">
                  ${SEVERIDADES.map(
                    (s) =>
                      `<option value="${s.codigo}" ${s.codigo === state.selectedSev ? "selected" : ""}>${s.codigo} — ${escapeHTML(s.nombre)}</option>`
                  ).join("")}
                </select>
              </div>
            </div>

            <div class="oaci-matrix-wrap" id="oaci-matrix-container"></div>
            <div id="oaci-live-result"></div>

            <div class="form-group">
              <label for="eval-justificacion">Justificación técnica de la evaluación</label>
              <textarea id="eval-justificacion" rows="2" placeholder="Fundamento según RAV 5 / RAV 139 / Doc 9859...">${escapeHTML(r.evaluacion?.justificacion || "")}</textarea>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary btn-sm">
                ${r.evaluacion ? "Actualizar evaluación de riesgo" : "Guardar evaluación de riesgo"}
              </button>
            </div>
          </form>
        `
          : r.evaluacion
          ? `
            <p><strong>Índice calculado:</strong> ${renderRiskBadge(r.indice_riesgo, r.tolerabilidad)} (Probabilidad ${r.probabilidad} × Severidad ${r.severidad})</p>
            <p class="muted">Evaluador: ${escapeHTML(r.evaluacion.evaluador_nombre || "Oficial SMS")} · ${formatDateTime(r.evaluacion.fecha_evaluacion)}</p>
            ${r.evaluacion.justificacion ? `<p>${escapeHTML(r.evaluacion.justificacion)}</p>` : ""}
          `
          : `<p class="muted">Este reporte aún está pendiente de evaluación por el Oficial de Seguridad Operacional.</p>`
      }
    </div>

    <div class="case-section">
      <h4>Acciones Correctivas y Preventivas</h4>
      ${accionesHtml}

      ${
        canManage && r.estado !== "cerrado"
          ? `
          <hr style="border:none;border-top:1px solid var(--border);margin:16px 0;" />
          <h4 style="margin-bottom:8px;">Asignar nueva acción correctiva o preventiva</h4>
          <form id="form-new-accion">
            <div class="form-grid-2">
              <div class="form-group">
                <label for="acc-tipo">Tipo de acción *</label>
                <select id="acc-tipo">
                  <option value="Correctiva">Correctiva</option>
                  <option value="Preventiva">Preventiva</option>
                </select>
              </div>
              <div class="form-group">
                <label for="acc-responsable">Responsable *</label>
                <select id="acc-responsable" required>
                  ${responsables
                    .map((u) => `<option value="${escapeHTML(u.id)}">${escapeHTML(u.nombre)} (${escapeHTML(u.cargo)})</option>`)
                    .join("")}
                </select>
              </div>
              <div class="form-group">
                <label for="acc-limite">Fecha límite *</label>
                <input type="date" id="acc-limite" required value="${new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)}" />
              </div>
            </div>
            <div class="form-group">
              <label for="acc-desc">Descripción de la medida *</label>
              <textarea id="acc-desc" rows="2" placeholder="Especifique la acción concreta a ejecutar para mitigar el peligro..." required></textarea>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary btn-sm">Asignar acción y notificar responsable</button>
            </div>
          </form>
        `
          : ""
      }
    </div>

    ${
      r.estado === "cerrado"
        ? `
        <div class="inline-alert success">
          <strong>Caso cerrado el ${formatDateTime(r.cerrado_en)}</strong><br />
          ${escapeHTML(r.notas_cierre || "Verificado por Seguridad Operacional.")}
        </div>
      `
        : canManage
        ? `
        <div class="case-section">
          <h4>Cierre del Caso</h4>
          <p class="muted">Al cerrar el caso se valida que todas las acciones estén cumplidas y se notifica automáticamente al reportante.</p>
          <div class="form-group">
            <label for="cierre-notas">Verificación final y notas de cierre</label>
            <textarea id="cierre-notas" rows="2" placeholder="Resumen de verificación de evidencias y eficacia de las medidas..."></textarea>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-success btn-sm" id="btn-cerrar-caso">Verificar y Cerrar Caso</button>
          </div>
        </div>
      `
        : ""
    }
  `;

  if (canManage && r.estado !== "cerrado") {
    renderInteractiveOACIMatrix();

    document.getElementById("eval-prob").addEventListener("change", (e) => {
      state.selectedProb = Number(e.target.value);
      renderInteractiveOACIMatrix();
    });
    document.getElementById("eval-sev").addEventListener("change", (e) => {
      state.selectedSev = e.target.value;
      renderInteractiveOACIMatrix();
    });

    document.getElementById("form-eval-riesgo").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await DataService.saveEvaluacionRiesgo(state.user, {
          reporte_id: r.id,
          probabilidad: state.selectedProb,
          severidad: state.selectedSev,
          justificacion: document.getElementById("eval-justificacion").value,
        });
        const calc = calcularRiesgoOACI(state.selectedProb, state.selectedSev);
        showToast(`Evaluación guardada: ${calc.indice_riesgo} (${calc.tolerabilidad})`, "success");
        await refreshAllData();
        openCaseModal(r.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("form-new-accion").addEventListener("submit", async (e) => {
      e.preventDefault();
      const desc = document.getElementById("acc-desc").value.trim();
      const limite = document.getElementById("acc-limite").value;
      if (desc.length < 5 || !limite) {
        showToast("Complete la descripción y fecha límite de la acción.", "error");
        return;
      }
      try {
        await DataService.createAccionCorrectiva(state.user, {
          reporte_id: r.id,
          tipo_accion: document.getElementById("acc-tipo").value,
          responsable_id: document.getElementById("acc-responsable").value,
          fecha_limite: limite,
          descripcion: desc,
        });
        showToast("Acción asignada. El caso pasó a 'En mitigación' y se notificó al responsable.", "success");
        await refreshAllData();
        openCaseModal(r.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("btn-cerrar-caso")?.addEventListener("click", async () => {
      try {
        await DataService.closeReporte(
          state.user,
          r.id,
          document.getElementById("cierre-notas").value
        );
        showToast(`Caso ${r.codigo} cerrado satisfactoriamente.`, "success");
        await refreshAllData();
        closeModal("modal-caso");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  body.querySelectorAll("[data-edit-accion]").forEach((btn) => {
    btn.addEventListener("click", () => openAccionModal(btn.dataset.editAccion));
  });

  openModal("modal-caso");
}

function renderInteractiveOACIMatrix() {
  const container = document.getElementById("oaci-matrix-container");
  const resultBox = document.getElementById("oaci-live-result");
  if (!container || !resultBox) return;

  const rowsHtml = PROBABILIDADES.map((p) => {
    const cells = SEVERIDADES.map((s) => {
      const calc = calcularRiesgoOACI(p.valor, s.codigo);
      const isSelected = p.valor === state.selectedProb && s.codigo === state.selectedSev;
      return `
        <td class="oaci-cell ${calc.tolerabilidad} ${isSelected ? "selected" : ""}"
            data-prob="${p.valor}" data-sev="${s.codigo}"
            title="${p.valor} ${p.nombre} × ${s.codigo} ${s.nombre} = ${calc.indice_riesgo} (${calc.tolerabilidad})">
          ${calc.indice_riesgo}<br /><small>${calc.tolerabilidad}</small>
        </td>
      `;
    }).join("");
    return `<tr><th>${p.valor} · ${escapeHTML(p.nombre)}</th>${cells}</tr>`;
  }).join("");

  container.innerHTML = `
    <table class="oaci-matrix">
      <thead>
        <tr>
          <th>Probabilidad / Severidad</th>
          ${SEVERIDADES.map((s) => `<th>${s.codigo}<br /><small>${escapeHTML(s.nombre)}</small></th>`).join("")}
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;

  container.querySelectorAll(".oaci-cell").forEach((cell) => {
    cell.addEventListener("click", () => {
      state.selectedProb = Number(cell.dataset.prob);
      state.selectedSev = cell.dataset.sev;
      document.getElementById("eval-prob").value = String(state.selectedProb);
      document.getElementById("eval-sev").value = state.selectedSev;
      renderInteractiveOACIMatrix();
    });
  });

  const current = calcularRiesgoOACI(state.selectedProb, state.selectedSev);
  resultBox.innerHTML = `
    <div class="risk-result-banner risk-${current.tolerabilidad}">
      <div>
        <strong>Resultado automático OACI:</strong> Índice <strong>${current.indice_riesgo}</strong> — Nivel <strong>${current.tolerabilidad}</strong>
        <div style="font-size:0.82rem;margin-top:2px;">${escapeHTML(current.criterio)}</div>
      </div>
    </div>
  `;
}

// ============================================================================
// VISTA: ACCIONES CORRECTIVAS Y MODAL DE ACTUALIZACIÓN (Módulo 4)
// ============================================================================
function renderAccionesTable() {
  const filtroEst = document.getElementById("filtro-acc-estado")?.value || "";
  const all = state.reportes.flatMap((r) =>
    (r.acciones || []).map((a) => ({ ...a, reporte_codigo: r.codigo, reporte_estado: r.estado }))
  );

  const visible = state.user.rol === "responsable"
    ? all.filter((a) => a.responsable_id === state.user.id)
    : all;

  const vencidasCount = visible.filter((a) => esAccionVencida(a)).length;
  const banner = document.getElementById("acciones-vencidas-banner");
  if (vencidasCount > 0) {
    banner.classList.remove("hidden");
    banner.innerHTML = `⚠️ <strong>Alerta de vencimiento:</strong> Existen <strong>${vencidasCount}</strong> acción(es) correctiva(s) con fecha límite vencida sin evidencia de cierre.`;
  } else {
    banner.classList.add("hidden");
  }

  const filtered = visible.filter((a) => {
    if (!filtroEst) return true;
    return estadoVisualAccion(a) === filtroEst;
  });

  const tbody = document.getElementById("acciones-tbody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">🛠️</div><strong>Sin acciones correctivas registradas</strong>Las medidas correctivas y preventivas asignadas tras evaluar un riesgo aparecerán aquí con su fecha límite y seguimiento.</div></td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((a) => {
      const canEdit =
        ["oficial_sms", "administrador"].includes(state.user.rol) ||
        a.responsable_id === state.user.id;
      return `
        <tr>
          <td>
            <button type="button" class="btn-link" data-open-case="${escapeHTML(a.reporte_id)}">${escapeHTML(a.reporte_codigo)}</button>
          </td>
          <td>${escapeHTML(a.tipo_accion)}</td>
          <td>
            ${escapeHTML(a.descripcion)}
            ${a.avance_notas ? `<div class="muted">Avance: ${escapeHTML(a.avance_notas)}</div>` : ""}
          </td>
          <td>${escapeHTML(a.responsable_nombre)}</td>
          <td>${formatDate(a.fecha_limite)}</td>
          <td>${renderEstadoAccionBadge(a)}</td>
          <td>
            ${
              canEdit && a.reporte_estado !== "cerrado"
                ? `<button type="button" class="btn btn-primary btn-xs" data-edit-accion="${escapeHTML(a.id)}">Registrar avance / cierre</button>`
                : `<span class="muted">${(a.evidencias || []).length} soporte(s)</span>`
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-open-case]").forEach((btn) => {
    btn.addEventListener("click", () => openCaseModal(btn.dataset.openCase));
  });
  tbody.querySelectorAll("[data-edit-accion]").forEach((btn) => {
    btn.addEventListener("click", () => openAccionModal(btn.dataset.editAccion));
  });
}

function openAccionModal(accionId) {
  let accion = null;
  let reporte = null;
  for (const r of state.reportes) {
    const found = (r.acciones || []).find((a) => a.id === accionId);
    if (found) {
      accion = found;
      reporte = r;
      break;
    }
  }
  if (!accion) return;

  const body = document.getElementById("modal-accion-body");
  body.innerHTML = `
    <p class="muted" style="margin-top:0;">Caso <strong>${escapeHTML(reporte.codigo)}</strong> · Fecha límite: <strong>${formatDate(accion.fecha_limite)}</strong></p>
    <p><strong>Medida asignada:</strong> ${escapeHTML(accion.descripcion)}</p>
    <form id="form-update-accion">
      <div class="form-group">
        <label for="ua-estado">Estado de la acción</label>
        <select id="ua-estado">
          <option value="pendiente" ${accion.estado === "pendiente" ? "selected" : ""}>Pendiente</option>
          <option value="en_progreso" ${accion.estado === "en_progreso" ? "selected" : ""}>En progreso</option>
          <option value="cumplida" ${accion.estado === "cumplida" ? "selected" : ""}>Cumplida (lista para verificación)</option>
        </select>
      </div>
      <div class="form-group">
        <label for="ua-notas">Notas de avance o detalle de cumplimiento</label>
        <textarea id="ua-notas" rows="3" placeholder="Describa las acciones ejecutadas...">${escapeHTML(accion.avance_notas || "")}</textarea>
      </div>
      <div class="form-group">
        <label for="ua-files">Adjuntar evidencia de cierre (foto o PDF)</label>
        <input type="file" id="ua-files" accept="image/*,.pdf" multiple />
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" data-close-modal="modal-accion">Cancelar</button>
        <button type="submit" class="btn btn-primary">Guardar actualización</button>
      </div>
    </form>
  `;

  body.querySelector("[data-close-modal]").addEventListener("click", () => closeModal("modal-accion"));
  body.querySelector("#form-update-accion").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const files = Array.from(document.getElementById("ua-files").files || []);
      await DataService.updateAccionCorrectiva(
        state.user,
        accion.id,
        {
          estado: document.getElementById("ua-estado").value,
          avance_notas: document.getElementById("ua-notas").value,
        },
        files
      );
      showToast("Acción actualizada correctamente.", "success");
      closeModal("modal-accion");
      await refreshAllData();
      if (!document.getElementById("modal-caso").classList.contains("hidden") && state.selectedCaseId) {
        openCaseModal(state.selectedCaseId);
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  openModal("modal-accion");
}

// ============================================================================
// VISTA: NOTIFICACIONES (Módulo 5)
// ============================================================================
function renderNotificaciones() {
  const container = document.getElementById("notificaciones-list");
  if (state.notificaciones.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🔔</div><strong>Sin notificaciones por el momento</strong>Aquí recibirá avisos automáticos cuando ingresen nuevos reportes, se asignen acciones correctivas o cambie el estado de un caso.</div>`;
    return;
  }

  container.innerHTML = state.notificaciones
    .map(
      (n) => `
      <div class="notif-item ${!n.leida && n.destinatario_id === state.user.id ? "unread" : ""}">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <strong>${escapeHTML(n.asunto)}</strong>
            <span class="badge ${n.enviado_correo ? "badge-ok" : "badge-info"}">
              ${n.enviado_correo ? "Correo enviado" : "Registrada en BD"}
            </span>
          </div>
          <p style="margin:0 0 6px;">${escapeHTML(n.mensaje)}</p>
          <small class="muted">Para: ${escapeHTML(n.destinatario_correo)} · ${formatDateTime(n.fecha_envio)}</small>
        </div>
        <div class="btn-group">
          ${
            n.reporte_id
              ? `<button type="button" class="btn btn-outline btn-xs" data-open-case="${escapeHTML(n.reporte_id)}">Ver caso</button>`
              : ""
          }
          ${
            !n.leida && n.destinatario_id === state.user.id
              ? `<button type="button" class="btn btn-primary btn-xs" data-mark-read="${escapeHTML(n.id)}">Marcar leída</button>`
              : ""
          }
        </div>
      </div>
    `
    )
    .join("");

  container.querySelectorAll("[data-open-case]").forEach((btn) => {
    btn.addEventListener("click", () => openCaseModal(btn.dataset.openCase));
  });
  container.querySelectorAll("[data-mark-read]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await DataService.markNotificationRead(btn.dataset.markRead);
      await refreshAllData();
    });
  });
}

// ============================================================================
// VISTA: HISTORIAL, EXPORTACIÓN Y AUDITORÍA (Módulo 7)
// ============================================================================
function getFilteredHistorialReportes() {
  const desde = document.getElementById("hist-desde")?.value || "";
  const hasta = document.getElementById("hist-hasta")?.value || "";
  const area = document.getElementById("hist-area")?.value || "";
  const tipo = document.getElementById("hist-tipo")?.value || "";
  const riesgo = document.getElementById("hist-riesgo")?.value || "";
  const estado = document.getElementById("hist-estado")?.value || "";

  return state.reportes.filter((r) => {
    const fechaDia = (r.fecha_hora || "").slice(0, 10);
    if (desde && fechaDia < desde) return false;
    if (hasta && fechaDia > hasta) return false;
    if (area && String(r.area_id) !== String(area)) return false;
    if (tipo && String(r.tipo_suceso_id) !== String(tipo)) return false;
    if (riesgo && r.tolerabilidad !== riesgo) return false;
    if (estado && r.estado !== estado) return false;
    return true;
  });
}

function renderHistorialTable() {
  const filtered = getFilteredHistorialReportes();
  const tbody = document.getElementById("historial-tbody");

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">No hay registros que coincidan con los filtros seleccionados.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHTML(r.codigo)}</strong></td>
        <td>${formatDate(r.fecha_hora)}</td>
        <td>${escapeHTML(r.area_nombre)}</td>
        <td>${escapeHTML(r.tipo_suceso_nombre)}</td>
        <td>${escapeHTML(r.descripcion.length > 75 ? r.descripcion.slice(0, 75) + "..." : r.descripcion)}</td>
        <td>${renderRiskBadge(r.indice_riesgo, r.tolerabilidad)}</td>
        <td>${renderEstadoReporteBadge(r.estado)}</td>
        <td><button type="button" class="btn btn-outline btn-xs" data-open-case="${escapeHTML(r.id)}">Ver</button></td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll("[data-open-case]").forEach((btn) => {
    btn.addEventListener("click", () => openCaseModal(btn.dataset.openCase));
  });
}

function summarizeAuditValues(obj) {
  if (!obj) return "—";
  const keys = ["codigo", "estado", "probabilidad", "severidad", "indice_riesgo", "tolerabilidad", "tipo_accion", "rol", "activo"];
  const picked = {};
  for (const k of keys) {
    if (obj[k] !== undefined) picked[k] = obj[k];
  }
  return JSON.stringify(Object.keys(picked).length ? picked : obj, null, 2);
}

function renderAuditoriaTable() {
  const tablaFiltro = document.getElementById("filtro-audit-tabla")?.value || "";
  const list = state.auditoria.filter((a) => !tablaFiltro || a.tabla_afectada === tablaFiltro);
  const tbody = document.getElementById("auditoria-tbody");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">Sin registros de auditoría para mostrar.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (a) => `
      <tr>
        <td style="white-space:nowrap;">${formatDateTime(a.fecha)}</td>
        <td><code>${escapeHTML(a.tabla_afectada)}</code></td>
        <td><span class="badge ${a.accion === "INSERT" ? "badge-ok" : a.accion === "UPDATE" ? "badge-mitig" : "badge-danger"}">${escapeHTML(a.accion)}</span></td>
        <td>${escapeHTML(a.usuario_correo || a.usuario_id || "Sistema")}</td>
        <td><pre class="json-diff">${escapeHTML(summarizeAuditValues(a.valores_anteriores))}</pre></td>
        <td><pre class="json-diff">${escapeHTML(summarizeAuditValues(a.valores_nuevos))}</pre></td>
      </tr>
    `
    )
    .join("");
}

// ============================================================================
// VISTA: ADMINISTRACIÓN (RF-11)
// ============================================================================
function renderAdminView() {
  if (state.user.rol !== "administrador") return;

  const tbody = document.getElementById("admin-users-tbody");
  tbody.innerHTML = state.catalogs.perfiles
    .map(
      (u) => `
      <tr>
        <td><strong>${escapeHTML(u.nombre)}</strong><div class="muted">${escapeHTML(u.cargo || "")}</div></td>
        <td>${escapeHTML(u.correo)}</td>
        <td>
          <select class="admin-role-select" data-user-id="${escapeHTML(u.id)}" ${u.id === state.user.id ? "disabled" : ""}>
            ${Object.entries(ROLES_INFO)
              .map(([k, info]) => `<option value="${k}" ${u.rol === k ? "selected" : ""}>${escapeHTML(info.label)}</option>`)
              .join("")}
          </select>
        </td>
        <td>
          <button type="button" class="btn btn-xs ${u.activo ? "btn-outline" : "btn-danger"}"
                  data-toggle-active="${escapeHTML(u.id)}" data-current-active="${u.activo}"
                  ${u.id === state.user.id ? "disabled" : ""}>
            ${u.activo ? "Activo" : "Inactivo"}
          </button>
        </td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll(".admin-role-select").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await DataService.updateUserProfile(state.user, sel.dataset.userId, { rol: sel.value });
        showToast("Rol actualizado y registrado en auditoría.", "success");
        await refreshAllData();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  tbody.querySelectorAll("[data-toggle-active]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nextState = btn.dataset.currentActive !== "true";
      try {
        await DataService.updateUserProfile(state.user, btn.dataset.toggleActive, { activo: nextState });
        showToast(`Usuario ${nextState ? "activado" : "desactivado"}.`, "info");
        await refreshAllData();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  document.getElementById("admin-areas-list").innerHTML = state.catalogs.areas
    .map((a) => `<li><strong>${escapeHTML(a.nombre)}</strong><div class="muted">${escapeHTML(a.descripcion || "")}</div></li>`)
    .join("");

  document.getElementById("admin-tipos-list").innerHTML = state.catalogs.tipos_suceso
    .map((t) => `<li><strong>${escapeHTML(t.nombre)}</strong><div class="muted">${escapeHTML(t.descripcion || "")}</div></li>`)
    .join("");
}

// ============================================================================
// Eventos Estáticos de Formularios y Botones
// ============================================================================
function closeMobileSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebar-overlay").classList.add("hidden");
}

function bindStaticEvents() {
  // Mostrar / ocultar contraseña en el login
  document.getElementById("btn-toggle-password")?.addEventListener("click", () => {
    const input = document.getElementById("login-password");
    const eyeOpen = document.getElementById("eye-icon-open");
    const eyeClosed = document.getElementById("eye-icon-closed");
    if (!input) return;
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    eyeOpen?.classList.toggle("hidden", !showing);
    eyeClosed?.classList.toggle("hidden", showing);
  });

  // Login con estado de carga y transición suave
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("login-error");
    const btn = document.getElementById("btn-login");
    errBox.classList.add("hidden");
    const email = document.getElementById("login-email").value;
    const pass = document.getElementById("login-password").value;

    btn.disabled = true;
    btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span> Verificando credenciales...`;

    try {
      const user = await DataService.login(email, pass);
      await enterApp(user, true);
      showToast(`Bienvenido(a), ${user.nombre}`, "success");
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Ingresar a la plataforma";
    }
  });

  // Recuperar contraseña
  document.getElementById("btn-forgot-password").addEventListener("click", () => {
    document.getElementById("forgot-msg").classList.add("hidden");
    openModal("modal-forgot");
  });

  document.getElementById("form-forgot").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msgBox = document.getElementById("forgot-msg");
    try {
      const msg = await DataService.requestPasswordReset(document.getElementById("forgot-email").value);
      msgBox.className = "inline-alert success";
      msgBox.textContent = msg;
    } catch (err) {
      msgBox.className = "inline-alert error";
      msgBox.textContent = err.message;
    }
    msgBox.classList.remove("hidden");
  });

  // Logout
  document.getElementById("btn-logout").addEventListener("click", async () => {
    await DataService.logout();
    showAuthScreen();
    showToast("Sesión cerrada.", "info");
  });

  // Demo quick role switcher & reset
  document.getElementById("quick-role-select").addEventListener("change", async (e) => {
    try {
      const user = await DataService.demoQuickSwitch(e.target.value);
      await enterApp(user);
      showToast(`Rol cambiado a ${ROLES_INFO[user.rol]?.label || user.rol}`, "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("btn-reset-demo").addEventListener("click", async () => {
    DataService.resetDemoData();
    const accounts = DataService.getDemoAccounts();
    const oficial = accounts.find((a) => a.rol === "oficial_sms") || accounts[0];
    await DataService.demoQuickSwitch(oficial.id);
    await enterApp(oficial);
    showToast("Datos de demostración restaurados.", "success");
  });

  // Botón único de contraer/expandir barra lateral (PC: icon-rail / Móvil: drawer)
  document.getElementById("btn-toggle-sidebar")?.addEventListener("click", () => {
    const isMobile = window.matchMedia("(max-width: 820px)").matches;
    if (isMobile) {
      document.getElementById("sidebar").classList.toggle("open");
      document.getElementById("sidebar-overlay").classList.toggle("hidden");
    } else {
      const shell = document.getElementById("app-shell");
      const collapsed = shell.classList.toggle("sidebar-collapsed");
      localStorage.setItem("sms_sidebar_collapsed", String(collapsed));
      // Reajustar gráficos Chart.js tras la animación del sidebar
      setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
    }
  });
  document.getElementById("btn-close-sidebar")?.addEventListener("click", closeMobileSidebar);
  document.getElementById("sidebar-overlay")?.addEventListener("click", closeMobileSidebar);

  // Botón de actualización manual en vivo
  document.getElementById("btn-top-refresh")?.addEventListener("click", async () => {
    const icon = document.getElementById("refresh-icon");
    icon?.classList.add("spin-anim");
    try {
      await refreshAllData();
      showToast("Datos sincronizados en tiempo real.", "info");
    } finally {
      setTimeout(() => icon?.classList.remove("spin-anim"), 450);
    }
  });

  // Botones topbar
  document.getElementById("btn-top-new-report").addEventListener("click", () => switchView("nuevo-reporte"));
  document.getElementById("btn-top-notif").addEventListener("click", () => switchView("notificaciones"));

  // Cerrar modales (clic en botón/backdrop o tecla Escape)
  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", () => closeModal(el.dataset.closeModal));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal:not(.hidden)").forEach((m) => m.classList.add("hidden"));
    }
  });

  // Previsualización de fotos del formulario de reporte (P-02)
  document.getElementById("rep-fotos").addEventListener("change", (e) => {
    const preview = document.getElementById("rep-fotos-preview");
    preview.innerHTML = "";
    for (const file of Array.from(e.target.files || [])) {
      const div = document.createElement("div");
      div.className = "preview-thumb";
      if (file.type.startsWith("image/")) {
        const url = URL.createObjectURL(file);
        div.innerHTML = `<img src="${url}" alt="${escapeHTML(file.name)}" /><span>${escapeHTML(file.name)}</span>`;
      } else {
        div.innerHTML = `<div style="height:68px;display:grid;place-items:center;font-size:24px;">📄</div><span>${escapeHTML(file.name)}</span>`;
      }
      preview.appendChild(div);
    }
  });

  // Envío de Nuevo Reporte con validación estricta de campos obligatorios (P-02 / P-03)
  document.getElementById("form-nuevo-reporte").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("rep-form-error");
    errBox.classList.add("hidden");

    const fechaEl = document.getElementById("rep-fecha");
    const areaEl = document.getElementById("rep-area");
    const tipoEl = document.getElementById("rep-tipo");
    const descEl = document.getElementById("rep-descripcion");

    [fechaEl, areaEl, tipoEl, descEl].forEach((el) => el.classList.remove("input-error"));

    const faltantes = [];
    if (!fechaEl.value) {
      faltantes.push("Fecha y hora");
      fechaEl.classList.add("input-error");
    }
    if (!areaEl.value) {
      faltantes.push("Área del aeródromo");
      areaEl.classList.add("input-error");
    }
    if (!tipoEl.value) {
      faltantes.push("Tipo de suceso");
      tipoEl.classList.add("input-error");
    }
    if (!descEl.value.trim() || descEl.value.trim().length < 10) {
      faltantes.push("Descripción detallada (mínimo 10 caracteres)");
      descEl.classList.add("input-error");
    }

    if (faltantes.length > 0) {
      errBox.textContent = `Complete los siguientes campos obligatorios: ${faltantes.join(", ")}.`;
      errBox.classList.remove("hidden");
      return;
    }

    try {
      const files = Array.from(document.getElementById("rep-fotos").files || []);
      const created = await DataService.createReporte(
        state.user,
        {
          fecha_hora: fechaEl.value,
          area_id: areaEl.value,
          tipo_suceso_id: tipoEl.value,
          ubicacion_especifica: document.getElementById("rep-ubicacion").value,
          descripcion: descEl.value,
          es_confidencial: document.getElementById("rep-confidencial").checked,
        },
        files
      );

      e.target.reset();
      document.getElementById("rep-fotos-preview").innerHTML = "";
      setCurrentDateTimeInput("rep-fecha");
      showToast(`Reporte ${created.codigo} registrado y enviado al Oficial SMS.`, "success");
      await refreshAllData();
      switchView("reportes");
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    }
  });

  // Filtros en vivo de Reportes, Acciones, Historial y Auditoría
  ["filtro-rep-texto", "filtro-rep-estado", "filtro-rep-riesgo"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", renderReportesTable);
    document.getElementById(id)?.addEventListener("change", renderReportesTable);
  });

  document.getElementById("filtro-acc-estado")?.addEventListener("change", renderAccionesTable);

  ["hist-desde", "hist-hasta", "hist-area", "hist-tipo", "hist-riesgo", "hist-estado"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderHistorialTable);
  });

  document.getElementById("filtro-audit-tabla")?.addEventListener("change", renderAuditoriaTable);

  // Pestañas Historial vs Auditoría
  document.querySelectorAll("[data-hist-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.histTab;
      document.querySelectorAll("[data-hist-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("hist-panel-reportes").classList.toggle("hidden", tab !== "reportes");
      document.getElementById("hist-panel-auditoria").classList.toggle("hidden", tab !== "auditoria");
    });
  });

  // Exportación Excel y PDF (RF-10 / P-10)
  const doExportExcel = (list) => {
    try {
      exportHistorialExcel(list, state.auditoria);
      showToast("Archivo Excel (.xlsx) generado correctamente.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  const doExportPDF = async (list, title) => {
    try {
      await exportHistorialPDF(list, title);
      showToast("Informe PDF para inspección INAC generado.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  document.getElementById("btn-export-excel").addEventListener("click", () =>
    doExportExcel(getFilteredHistorialReportes())
  );
  document.getElementById("btn-export-pdf").addEventListener("click", () =>
    doExportPDF(getFilteredHistorialReportes(), "Historial de Reportes de Seguridad Operacional (INAC)")
  );
  document.getElementById("btn-dash-export-xlsx").addEventListener("click", () => doExportExcel(state.reportes));
  document.getElementById("btn-dash-export-pdf").addEventListener("click", () =>
    doExportPDF(state.reportes, "Informe Ejecutivo de Indicadores de Rendimiento (SPI)")
  );

  // Administración: nuevo usuario y catálogos
  document.getElementById("btn-open-new-user").addEventListener("click", () => openModal("modal-user"));

  document.getElementById("form-create-user").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await DataService.createUser(state.user, {
        nombre: document.getElementById("nu-nombre").value,
        cargo: document.getElementById("nu-cargo").value,
        correo: document.getElementById("nu-correo").value,
        password: document.getElementById("nu-pass").value,
        rol: document.getElementById("nu-rol").value,
        area_id: document.getElementById("nu-area").value || null,
      });
      e.target.reset();
      closeModal("modal-user");
      showToast("Usuario registrado correctamente.", "success");
      await refreshAllData();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("form-new-area").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await DataService.createCatalogItem(state.user, "areas", {
        nombre: document.getElementById("new-area-nombre").value,
        descripcion: document.getElementById("new-area-desc").value,
      });
      e.target.reset();
      showToast("Área agregada al catálogo.", "success");
      await refreshAllData();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("form-new-tipo").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await DataService.createCatalogItem(state.user, "tipos_suceso", {
        nombre: document.getElementById("new-tipo-nombre").value,
        descripcion: document.getElementById("new-tipo-desc").value,
      });
      e.target.reset();
      showToast("Tipo de suceso agregado al catálogo.", "success");
      await refreshAllData();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

document.addEventListener("DOMContentLoaded", init);
