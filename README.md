# SMS IASABEL — Plataforma Web de Gestión de la Seguridad Operacional

**Trabajo Especial de Grado — UNEFA Núcleo Lara (Ingeniería de Sistemas)**  
**Autor:** Eduardo Rodríguez · **Tutor:** José Rodríguez  
**Institución:** Instituto Autónomo de Servicios de Aeropuertos Bolivarianos del Estado Lara (IASABEL) — Aeropuerto Internacional Jacinto Lara (SVBM), Barquisimeto.  
**Marco Normativo:** OACI Anexo 19 / Doc 9859 · RAV 5 · RAV 139 (INAC).

---

## 1. Estructura del Proyecto

```text
sms-iasabel/
├── index.html                          # Interfaz principal HTML5 (7 módulos + Admin)
├── css/
│   └── styles.css                      # Diseño institucional responsive (PC, tablet y móvil)
├── js/
│   ├── config.js                       # Credenciales Supabase (vacío = Modo Demo Integrado)
│   ├── oaci.js                         # Matriz OACI 5×5 exacta (pág. 22), roles y utilidades
│   ├── demoSeed.js                     # Datos iniciales realistas del Aeropuerto Jacinto Lara
│   ├── dataService.js                  # Capa de datos dual: Supabase real + Modo Demo (RLS)
│   ├── charts.js                       # Módulo 6: Panel de Indicadores SPI con Chart.js
│   ├── exports.js                      # Módulo 7: Exportación Excel (SheetJS) y PDF INAC (jsPDF)
│   └── app.js                          # Controlador de vistas, formularios y modales
└── supabase/
    ├── sql/
    │   ├── 01_schema.sql               # 9 tablas relacionales + índices + enumerados
    │   ├── 02_triggers_audit_matrix.sql# Código SMS secuencial, Matriz OACI, estados, auditoría y vista confidencial
    │   ├── 03_rls_policies.sql         # Seguridad a nivel de fila (RLS) por los 5 roles
    │   └── 04_storage_and_seed.sql     # Bucket privado 'evidencias' + áreas y tipos iniciales
    └── functions/
        ├── enviar-notificacion/index.ts# Edge Function de correos automáticos vía Resend API
        └── admin-users/index.ts        # Edge Function segura para alta de usuarios (Administrador)
```

---

## 2. Ejecución Inmediata (Modo Demo Integrado)

Sin necesidad de configurar Supabase aún, puedes abrir y demostrar el sistema completo en tu equipo:

1. Abre la carpeta `sms-iasabel` en **Visual Studio Code**.
2. Inicia la extensión **Live Server** sobre `index.html` (o ejecuta `python -m http.server 8080` en la terminal).
3. Ingresa en tu navegador a `http://localhost:8080` (o el puerto de Live Server).

### Cuentas preconfiguradas en Modo Demo (los 5 roles)
Contraseña de todas las cuentas demo: **`Iasabel2026*`**

| Rol | Correo | Capacidades |
| --- | --- | --- |
| **Oficial SMS** | `oficial@iasabel.gob.ve` | Ver todos los reportes, evaluar riesgos (Matriz OACI), crear acciones, cerrar casos, exportar INAC |
| **Reportante** | `reportante@iasabel.gob.ve` | Registrar reportes con fotos, opción confidencial y consultar únicamente sus propios reportes |
| **Responsable** | `responsable@iasabel.gob.ve` | Ver sus acciones asignadas, registrar avances y subir evidencias de cierre |
| **Gerencia** | `gerencia@iasabel.gob.ve` | Consultar Panel SPI, reportes, auditoría y exportaciones en modo solo lectura |
| **Administrador** | `admin@iasabel.gob.ve` | Gestionar usuarios, roles, áreas del aeródromo y tipos de suceso |

---

## 3. Conexión a Supabase Real (Producción / Nube)

Cuando estés listo para conectar tu proyecto **SMS-IASABEL** en [supabase.com](https://supabase.com):

1. **Crear proyecto** en Supabase llamado `SMS-IASABEL`.
2. **Ejecutar los 4 scripts SQL** en *SQL Editor* en estricto orden:
   - `supabase/sql/01_schema.sql`
   - `supabase/sql/02_triggers_audit_matrix.sql`
   - `supabase/sql/03_rls_policies.sql`
   - `supabase/sql/04_storage_and_seed.sql`
3. **Crear el primer Administrador** en *Authentication → Users → Add user* (marca *Auto Confirm User*) y luego en *Table Editor → `perfiles`* cambia su columna `rol` a `administrador`.
4. **Desplegar las Edge Functions** (opcional para correos reales con [Resend](https://resend.com) y creación de usuarios):
   ```bash
   supabase login
   supabase link --project-ref TU_PROJECT_REF
   supabase secrets set RESEND_API_KEY=re_tu_api_key SMS_FROM_EMAIL="SMS IASABEL <onboarding@resend.dev>"
   supabase functions deploy enviar-notificacion
   supabase functions deploy admin-users
   ```
5. **Configurar credenciales en el frontend**: abre `js/config.js` y pega tu `SUPABASE_URL` y `SUPABASE_ANON_KEY`. Al recargar la página, la plataforma cambiará automáticamente de *Modo Demo* a *Conectado a Supabase*.

---

## 4. Guía de Verificación del Plan de Pruebas (P-01 a P-12)

| N.º | Prueba | Cómo validarla en la plataforma |
| --- | --- | --- |
| **P-01** | Inicio de sesión | Ingresar con `oficial@iasabel.gob.ve` + `Iasabel2026*` (acceso concedido) y luego con contraseña errónea (acceso rechazado). |
| **P-02** | Registro de reporte | Como **Reportante**, ir a *Nuevo Reporte*, adjuntar una imagen y enviar → genera código `SMS-2026-XXXX` con foto visible en la ficha. |
| **P-03** | Campos obligatorios | Intentar enviar *Nuevo Reporte* vacío → bloquea el envío y resalta los campos faltantes. |
| **P-04** | Cálculo del riesgo | Como **Oficial SMS**, abrir un caso y seleccionar Probabilidad **4** y Severidad **B** → muestra índice **4B** y nivel **Intolerable**. |
| **P-05** | Acción correctiva | Asignar una acción con responsable y fecha límite → el estado del caso cambia automáticamente a **En mitigación**. |
| **P-06** | Notificaciones | Revisar el módulo *Notificaciones* tras registrar un reporte y asignar una acción → aparecen avisos al Oficial y al Responsable. |
| **P-07** | Seguridad de roles | Iniciar sesión como `reportante@iasabel.gob.ve` → en *Mis Reportes* solo se muestran sus propios reportes (los de María Fernández quedan ocultos). |
| **P-08** | Auditoría | Modificar la severidad en un caso evaluado e ir a *Historial y Auditoría → Registro de Auditoría Inmutable* → se registra `valor_anterior`, `valor_nuevo`, usuario y fecha. |
| **P-09** | Panel de indicadores | Registrar un nuevo reporte y abrir *Panel SPI* → KPIs y los 4 gráficos Chart.js se actualizan al instante. |
| **P-10** | Exportación | En *Historial y Auditoría*, aplicar filtros y pulsar *Descargar Excel (.xlsx)* y *Descargar PDF (INAC)*. |
| **P-11** | Compatibilidad | Abrir en Chrome, Edge, Firefox y vista móvil (DevTools o teléfono) → interfaz adaptable y menú colapsable. |
| **P-12** | Usabilidad | Cronometrar el registro completo de un reporte por personal operativo (< 5 minutos). |
