-- ============================================================================
-- SMS IASABEL - Aeropuerto Internacional Jacinto Lara (Barquisimeto, Lara)
-- 01_schema.sql: Estructura relacional de las 9 tablas del sistema
-- Cumplimiento normativo: OACI Anexo 19 / Doc 9859, RAV 5, RAV 139 (INAC)
-- ============================================================================

-- Extensiones útiles
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Tipos enumerados (coherentes con el diseño del TEG)
DO $$ BEGIN
    CREATE TYPE rol_usuario AS ENUM (
        'reportante',
        'oficial_sms',
        'responsable',
        'gerencia',
        'administrador'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE estado_reporte AS ENUM (
        'abierto',
        'en_evaluacion',
        'en_mitigacion',
        'cerrado'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE nivel_tolerabilidad AS ENUM (
        'Aceptable',
        'Tolerable',
        'Intolerable'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE tipo_accion_sms AS ENUM (
        'Correctiva',
        'Preventiva'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE estado_accion AS ENUM (
        'pendiente',
        'en_progreso',
        'cumplida'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 1. Tabla: areas (Áreas del aeródromo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.areas (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL UNIQUE,
    descripcion TEXT,
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Tabla: tipos_suceso (Peligro, Incidente, Cuasi-incidente, Condición insegura)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tipos_suceso (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL UNIQUE,
    descripcion TEXT,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Tabla: perfiles (Vinculada a auth.users de Supabase)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.perfiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL,
    cargo VARCHAR(120) NOT NULL DEFAULT 'Personal Operativo',
    area_id INTEGER REFERENCES public.areas(id) ON DELETE SET NULL,
    correo VARCHAR(180) NOT NULL UNIQUE,
    rol rol_usuario NOT NULL DEFAULT 'reportante',
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Tabla: reportes (Reportes de peligros, incidentes y condiciones inseguras)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reportes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(30) NOT NULL UNIQUE,
    fecha_hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    area_id INTEGER NOT NULL REFERENCES public.areas(id),
    tipo_suceso_id INTEGER NOT NULL REFERENCES public.tipos_suceso(id),
    ubicacion_especifica VARCHAR(200),
    descripcion TEXT NOT NULL CHECK (char_length(trim(descripcion)) >= 10),
    reportante_id UUID NOT NULL REFERENCES public.perfiles(id),
    es_confidencial BOOLEAN NOT NULL DEFAULT FALSE,
    estado estado_reporte NOT NULL DEFAULT 'abierto',
    notas_cierre TEXT,
    cerrado_por UUID REFERENCES public.perfiles(id),
    cerrado_en TIMESTAMPTZ,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reportes_estado ON public.reportes(estado);
CREATE INDEX IF NOT EXISTS idx_reportes_area ON public.reportes(area_id);
CREATE INDEX IF NOT EXISTS idx_reportes_tipo ON public.reportes(tipo_suceso_id);
CREATE INDEX IF NOT EXISTS idx_reportes_fecha ON public.reportes(fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_reportes_reportante ON public.reportes(reportante_id);

-- ----------------------------------------------------------------------------
-- 5. Tabla: evaluaciones_riesgo (Matriz OACI Doc 9859)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evaluaciones_riesgo (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporte_id UUID NOT NULL UNIQUE REFERENCES public.reportes(id) ON DELETE CASCADE,
    probabilidad SMALLINT NOT NULL CHECK (probabilidad BETWEEN 1 AND 5),
    severidad CHAR(1) NOT NULL CHECK (severidad IN ('A', 'B', 'C', 'D', 'E')),
    indice_riesgo VARCHAR(4) NOT NULL,
    tolerabilidad nivel_tolerabilidad NOT NULL,
    justificacion TEXT,
    evaluador_id UUID NOT NULL REFERENCES public.perfiles(id),
    fecha_evaluacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eval_tolerabilidad ON public.evaluaciones_riesgo(tolerabilidad);

-- ----------------------------------------------------------------------------
-- 6. Tabla: acciones_correctivas (Acciones correctivas y preventivas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.acciones_correctivas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporte_id UUID NOT NULL REFERENCES public.reportes(id) ON DELETE CASCADE,
    tipo_accion tipo_accion_sms NOT NULL DEFAULT 'Correctiva',
    descripcion TEXT NOT NULL CHECK (char_length(trim(descripcion)) >= 5),
    responsable_id UUID NOT NULL REFERENCES public.perfiles(id),
    fecha_limite DATE NOT NULL,
    estado estado_accion NOT NULL DEFAULT 'pendiente',
    avance_notas TEXT,
    fecha_cierre TIMESTAMPTZ,
    creado_por UUID NOT NULL REFERENCES public.perfiles(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acciones_reporte ON public.acciones_correctivas(reporte_id);
CREATE INDEX IF NOT EXISTS idx_acciones_responsable ON public.acciones_correctivas(responsable_id);
CREATE INDEX IF NOT EXISTS idx_acciones_estado ON public.acciones_correctivas(estado);
CREATE INDEX IF NOT EXISTS idx_acciones_fecha_limite ON public.acciones_correctivas(fecha_limite);

-- ----------------------------------------------------------------------------
-- 7. Tabla: evidencias (Fotografías y documentos adjuntos en Storage privado)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evidencias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporte_id UUID REFERENCES public.reportes(id) ON DELETE CASCADE,
    accion_id UUID REFERENCES public.acciones_correctivas(id) ON DELETE CASCADE,
    nombre_archivo VARCHAR(255) NOT NULL,
    ruta_storage TEXT NOT NULL,
    tipo_mime VARCHAR(120),
    tamano_bytes BIGINT,
    subido_por UUID NOT NULL REFERENCES public.perfiles(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_evidencia_vinculo CHECK (reporte_id IS NOT NULL OR accion_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_evidencias_reporte ON public.evidencias(reporte_id);
CREATE INDEX IF NOT EXISTS idx_evidencias_accion ON public.evidencias(accion_id);

-- ----------------------------------------------------------------------------
-- 8. Tabla: notificaciones (Historial y cola de notificaciones por correo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notificaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    destinatario_id UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
    destinatario_correo VARCHAR(180) NOT NULL,
    asunto VARCHAR(220) NOT NULL,
    mensaje TEXT NOT NULL,
    tipo_evento VARCHAR(60) NOT NULL,
    reporte_id UUID REFERENCES public.reportes(id) ON DELETE SET NULL,
    accion_id UUID REFERENCES public.acciones_correctivas(id) ON DELETE SET NULL,
    enviado_correo BOOLEAN NOT NULL DEFAULT FALSE,
    leida BOOLEAN NOT NULL DEFAULT FALSE,
    fecha_envio TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notificaciones_dest ON public.notificaciones(destinatario_id, fecha_envio DESC);

-- ----------------------------------------------------------------------------
-- 9. Tabla: auditoria (Trazabilidad inmutable RNF-02 / Prueba P-08)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auditoria (
    id BIGSERIAL PRIMARY KEY,
    tabla_afectada VARCHAR(80) NOT NULL,
    registro_id TEXT NOT NULL,
    accion VARCHAR(15) NOT NULL CHECK (accion IN ('INSERT', 'UPDATE', 'DELETE')),
    valores_anteriores JSONB,
    valores_nuevos JSONB,
    usuario_id UUID,
    usuario_correo VARCHAR(180),
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON public.auditoria(fecha DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_tabla ON public.auditoria(tabla_afectada);

-- Tabla auxiliar para numeración secuencial anual de códigos SMS-AAAA-NNNN (RF-02)
CREATE TABLE IF NOT EXISTS public.secuencia_reportes (
    anio INTEGER PRIMARY KEY,
    ultimo_numero INTEGER NOT NULL DEFAULT 0
);
