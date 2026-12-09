-- ============================================================================
-- SMS IASABEL - 00_limpiar_borrador_anterior.sql
-- EJECUTAR SOLO UNA VEZ si el proyecto Supabase tenía el borrador v0.1 de oct.
-- Elimina las tablas viejas (14 entidades preliminares) para instalar limpio
-- el esquema definitivo de 9 tablas aprobado en el TEG.
-- ============================================================================

DROP VIEW IF EXISTS public.v_reportes_detalle CASCADE;

-- Tablas del borrador v0.1 (octubre)
DROP TABLE IF EXISTS public.seguimientos CASCADE;
DROP TABLE IF EXISTS public.acciones_mitigacion CASCADE;
DROP TABLE IF EXISTS public.adjuntos CASCADE;
DROP TABLE IF EXISTS public.reportes_peligro CASCADE;
DROP TABLE IF EXISTS public.auditoria_log CASCADE;
DROP TABLE IF EXISTS public.usuarios CASCADE;
DROP TABLE IF EXISTS public.roles CASCADE;
DROP TABLE IF EXISTS public.departamentos CASCADE;
DROP TABLE IF EXISTS public.ubicaciones CASCADE;
DROP TABLE IF EXISTS public.categorias_peligro CASCADE;
DROP TABLE IF EXISTS public.probabilidades CASCADE;
DROP TABLE IF EXISTS public.severidades CASCADE;

-- Tablas que comparten nombre entre v0.1 y v1.0 (recrear con columnas del TEG)
DROP TABLE IF EXISTS public.evidencias CASCADE;
DROP TABLE IF EXISTS public.acciones_correctivas CASCADE;
DROP TABLE IF EXISTS public.evaluaciones_riesgo CASCADE;
DROP TABLE IF EXISTS public.notificaciones CASCADE;
DROP TABLE IF EXISTS public.auditoria CASCADE;
DROP TABLE IF EXISTS public.reportes CASCADE;
DROP TABLE IF EXISTS public.perfiles CASCADE;
DROP TABLE IF EXISTS public.areas CASCADE;
DROP TABLE IF EXISTS public.tipos_suceso CASCADE;
DROP TABLE IF EXISTS public.secuencia_reportes CASCADE;

-- Funciones del borrador v0.1
DROP FUNCTION IF EXISTS public.rol_actual() CASCADE;
DROP FUNCTION IF EXISTS public.registrar_auditoria() CASCADE;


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


-- ============================================================================
-- SMS IASABEL - 02_triggers_audit_matrix.sql
-- Reglas automáticas en BD (Etapa 3 del TEG):
-- 1. Código secuencial único SMS-AAAA-0001 (RF-02)
-- 2. Cálculo automático de Matriz de Riesgos OACI Doc 9859 (RF-04 / P-04)
-- 3. Transiciones automáticas de estado del ciclo SMS (RF-06 / P-05)
-- 4. Registro de auditoría automático e inmutable (RNF-02 / P-08)
-- 5. Vista segura que protege reportes confidenciales (RF-03)
-- 6. Alta automática de perfil cuando se crea usuario en Auth
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Generación de código secuencial único: SMS-AAAA-0001 (RF-02)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generar_codigo_reporte()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_anio INTEGER;
    v_siguiente INTEGER;
BEGIN
    IF NEW.codigo IS NULL OR trim(NEW.codigo) = '' THEN
        v_anio := EXTRACT(YEAR FROM COALESCE(NEW.fecha_hora, NOW()))::INTEGER;

        INSERT INTO public.secuencia_reportes (anio, ultimo_numero)
        VALUES (v_anio, 1)
        ON CONFLICT (anio)
        DO UPDATE SET ultimo_numero = public.secuencia_reportes.ultimo_numero + 1
        RETURNING ultimo_numero INTO v_siguiente;

        NEW.codigo := 'SMS-' || v_anio::TEXT || '-' || LPAD(v_siguiente::TEXT, 4, '0');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reportes_codigo ON public.reportes;
CREATE TRIGGER trg_reportes_codigo
BEFORE INSERT ON public.reportes
FOR EACH ROW
EXECUTE FUNCTION public.generar_codigo_reporte();

-- ----------------------------------------------------------------------------
-- 2. Matriz de Evaluación de Riesgos OACI Doc 9859 exacta (pág. 22 del TEG)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calcular_tolerabilidad_oaci(
    p_probabilidad SMALLINT,
    p_severidad CHAR(1)
)
RETURNS nivel_tolerabilidad
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_indice TEXT := p_probabilidad::TEXT || UPPER(p_severidad);
BEGIN
    IF v_indice IN ('5A', '5B', '5C', '4A', '4B', '3A') THEN
        RETURN 'Intolerable'::nivel_tolerabilidad;
    ELSIF v_indice IN ('5D', '5E', '4C', '4D', '4E', '3B', '3C', '3D', '2A', '2B', '2C', '1A') THEN
        RETURN 'Tolerable'::nivel_tolerabilidad;
    ELSIF v_indice IN ('3E', '2D', '2E', '1B', '1C', '1D', '1E') THEN
        RETURN 'Aceptable'::nivel_tolerabilidad;
    ELSE
        RAISE EXCEPTION 'Combinación de probabilidad (%) y severidad (%) inválida para la matriz OACI.', p_probabilidad, p_severidad;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_calcular_evaluacion()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.severidad := UPPER(NEW.severidad);
    NEW.indice_riesgo := NEW.probabilidad::TEXT || NEW.severidad;
    NEW.tolerabilidad := public.calcular_tolerabilidad_oaci(NEW.probabilidad, NEW.severidad);
    NEW.actualizado_en := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_evaluacion_calcular ON public.evaluaciones_riesgo;
CREATE TRIGGER trg_evaluacion_calcular
BEFORE INSERT OR UPDATE OF probabilidad, severidad ON public.evaluaciones_riesgo
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_calcular_evaluacion();

-- ----------------------------------------------------------------------------
-- 3. Transiciones automáticas de estado del caso (RF-06 / P-05)
-- ----------------------------------------------------------------------------
-- Cuando se evalúa un reporte abierto -> pasa automáticamente a 'en_evaluacion'
CREATE OR REPLACE FUNCTION public.trg_fn_estado_tras_evaluacion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    UPDATE public.reportes
    SET estado = 'en_evaluacion',
        actualizado_en = NOW()
    WHERE id = NEW.reporte_id
      AND estado = 'abierto';
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_estado_tras_evaluacion ON public.evaluaciones_riesgo;
CREATE TRIGGER trg_estado_tras_evaluacion
AFTER INSERT ON public.evaluaciones_riesgo
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_estado_tras_evaluacion();

-- Cuando se registra una acción correctiva/preventiva -> el reporte pasa a 'en_mitigacion'
CREATE OR REPLACE FUNCTION public.trg_fn_estado_tras_accion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    UPDATE public.reportes
    SET estado = 'en_mitigacion',
        actualizado_en = NOW()
    WHERE id = NEW.reporte_id
      AND estado IN ('abierto', 'en_evaluacion');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_estado_tras_accion ON public.acciones_correctivas;
CREATE TRIGGER trg_estado_tras_accion
AFTER INSERT ON public.acciones_correctivas
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_estado_tras_accion();

-- Actualización automática de fecha_cierre en acciones y validación de cierre de reporte
CREATE OR REPLACE FUNCTION public.trg_fn_accion_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.actualizado_en := NOW();
    IF NEW.estado = 'cumplida' AND (OLD IS NULL OR OLD.estado <> 'cumplida') THEN
        NEW.fecha_cierre := COALESCE(NEW.fecha_cierre, NOW());
    ELSIF NEW.estado <> 'cumplida' THEN
        NEW.fecha_cierre := NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_acciones_timestamps ON public.acciones_correctivas;
CREATE TRIGGER trg_acciones_timestamps
BEFORE INSERT OR UPDATE ON public.acciones_correctivas
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_accion_timestamps();

-- Validación antes de cerrar un reporte: si hay acciones pendientes, impedir cierre
CREATE OR REPLACE FUNCTION public.trg_fn_validar_cierre_reporte()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_acciones_pendientes INTEGER;
BEGIN
    NEW.actualizado_en := NOW();
    IF NEW.estado = 'cerrado' AND (OLD.estado IS DISTINCT FROM 'cerrado') THEN
        SELECT COUNT(*) INTO v_acciones_pendientes
        FROM public.acciones_correctivas
        WHERE reporte_id = NEW.id
          AND estado <> 'cumplida';

        IF v_acciones_pendientes > 0 THEN
            RAISE EXCEPTION 'No se puede cerrar el reporte % porque existen % acciones correctivas sin cumplir.', NEW.codigo, v_acciones_pendientes;
        END IF;

        NEW.cerrado_en := COALESCE(NEW.cerrado_en, NOW());
        NEW.cerrado_por := COALESCE(NEW.cerrado_por, auth.uid());
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_cierre_reporte ON public.reportes;
CREATE TRIGGER trg_validar_cierre_reporte
BEFORE UPDATE ON public.reportes
FOR EACH ROW
EXECUTE FUNCTION public.trg_fn_validar_cierre_reporte();

-- ----------------------------------------------------------------------------
-- 4. Auditoría automática e inmutable (RNF-02 / Prueba P-08)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_auditoria()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_usuario_id UUID;
    v_correo VARCHAR(180);
    v_registro_id TEXT;
BEGIN
    v_usuario_id := auth.uid();
    IF v_usuario_id IS NOT NULL THEN
        SELECT correo INTO v_correo FROM public.perfiles WHERE id = v_usuario_id;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_registro_id := COALESCE(to_jsonb(NEW)->>'id', '');
        INSERT INTO public.auditoria (tabla_afectada, registro_id, accion, valores_anteriores, valores_nuevos, usuario_id, usuario_correo)
        VALUES (TG_TABLE_NAME, v_registro_id, 'INSERT', NULL, to_jsonb(NEW), v_usuario_id, v_correo);
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        v_registro_id := COALESCE(to_jsonb(NEW)->>'id', '');
        IF to_jsonb(OLD) IS DISTINCT FROM to_jsonb(NEW) THEN
            INSERT INTO public.auditoria (tabla_afectada, registro_id, accion, valores_anteriores, valores_nuevos, usuario_id, usuario_correo)
            VALUES (TG_TABLE_NAME, v_registro_id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), v_usuario_id, v_correo);
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        v_registro_id := COALESCE(to_jsonb(OLD)->>'id', '');
        INSERT INTO public.auditoria (tabla_afectada, registro_id, accion, valores_anteriores, valores_nuevos, usuario_id, usuario_correo)
        VALUES (TG_TABLE_NAME, v_registro_id, 'DELETE', to_jsonb(OLD), NULL, v_usuario_id, v_correo);
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_reportes ON public.reportes;
CREATE TRIGGER trg_audit_reportes
AFTER INSERT OR UPDATE OR DELETE ON public.reportes
FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

DROP TRIGGER IF EXISTS trg_audit_evaluaciones ON public.evaluaciones_riesgo;
CREATE TRIGGER trg_audit_evaluaciones
AFTER INSERT OR UPDATE OR DELETE ON public.evaluaciones_riesgo
FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

DROP TRIGGER IF EXISTS trg_audit_acciones ON public.acciones_correctivas;
CREATE TRIGGER trg_audit_acciones
AFTER INSERT OR UPDATE OR DELETE ON public.acciones_correctivas
FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

DROP TRIGGER IF EXISTS trg_audit_perfiles ON public.perfiles;
CREATE TRIGGER trg_audit_perfiles
AFTER INSERT OR UPDATE OR DELETE ON public.perfiles
FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

-- ----------------------------------------------------------------------------
-- 5. Alta automática de perfil desde Supabase Auth
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.perfiles (id, nombre, cargo, correo, rol)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'nombre', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'cargo', 'Personal Operativo'),
        NEW.email,
        COALESCE((NEW.raw_user_meta_data->>'rol')::rol_usuario, 'reportante')
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 6. Vista segura de reportes con enmascaramiento de confidencialidad (RF-03)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_reportes_detalle
WITH (security_invoker = true) AS
SELECT
    r.id,
    r.codigo,
    r.fecha_hora,
    r.area_id,
    a.nombre AS area_nombre,
    r.tipo_suceso_id,
    t.nombre AS tipo_suceso_nombre,
    r.ubicacion_especifica,
    r.descripcion,
    r.es_confidencial,
    r.estado,
    r.notas_cierre,
    r.cerrado_en,
    r.creado_en,
    r.actualizado_en,
    CASE
        WHEN r.es_confidencial AND r.reportante_id <> auth.uid() THEN NULL
        ELSE r.reportante_id
    END AS reportante_visible_id,
    CASE
        WHEN r.es_confidencial AND r.reportante_id <> auth.uid() THEN 'Reporte Confidencial'
        ELSE p.nombre
    END AS reportante_nombre,
    CASE
        WHEN r.es_confidencial AND r.reportante_id <> auth.uid() THEN NULL
        ELSE p.cargo
    END AS reportante_cargo,
    e.id AS evaluacion_id,
    e.probabilidad,
    e.severidad,
    e.indice_riesgo,
    e.tolerabilidad,
    e.justificacion AS evaluacion_justificacion,
    e.fecha_evaluacion,
    pe.nombre AS evaluador_nombre
FROM public.reportes r
JOIN public.areas a ON a.id = r.area_id
JOIN public.tipos_suceso t ON t.id = r.tipo_suceso_id
JOIN public.perfiles p ON p.id = r.reportante_id
LEFT JOIN public.evaluaciones_riesgo e ON e.reporte_id = r.id
LEFT JOIN public.perfiles pe ON pe.id = e.evaluador_id;


-- ============================================================================
-- SMS IASABEL - 03_rls_policies.sql
-- Seguridad a nivel de fila (Row Level Security) por los 5 roles (RNF-01 / P-07)
-- ============================================================================

-- Funciones auxiliares SECURITY DEFINER para evitar recursión cruzada en RLS
CREATE OR REPLACE FUNCTION public.obtener_mi_rol()
RETURNS rol_usuario
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT rol FROM public.perfiles WHERE id = auth.uid() AND activo = TRUE LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.es_responsable_de_reporte(p_reporte_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.acciones_correctivas ac
        WHERE ac.reporte_id = p_reporte_id
          AND ac.responsable_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.es_reportante_de_reporte(p_reporte_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.reportes r
        WHERE r.id = p_reporte_id
          AND r.reportante_id = auth.uid()
    );
$$;

-- Activar RLS en todas las tablas del sistema
ALTER TABLE public.areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipos_suceso ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reportes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluaciones_riesgo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acciones_correctivas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.secuencia_reportes ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Catálogos: areas y tipos_suceso
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "areas_select_auth" ON public.areas;
CREATE POLICY "areas_select_auth" ON public.areas
    FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "areas_admin_all" ON public.areas;
CREATE POLICY "areas_admin_all" ON public.areas
    FOR ALL TO authenticated
    USING (public.obtener_mi_rol() = 'administrador')
    WITH CHECK (public.obtener_mi_rol() = 'administrador');

DROP POLICY IF EXISTS "tipos_select_auth" ON public.tipos_suceso;
CREATE POLICY "tipos_select_auth" ON public.tipos_suceso
    FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "tipos_admin_all" ON public.tipos_suceso;
CREATE POLICY "tipos_admin_all" ON public.tipos_suceso
    FOR ALL TO authenticated
    USING (public.obtener_mi_rol() = 'administrador')
    WITH CHECK (public.obtener_mi_rol() = 'administrador');

-- ----------------------------------------------------------------------------
-- Perfiles
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "perfiles_select" ON public.perfiles;
CREATE POLICY "perfiles_select" ON public.perfiles
    FOR SELECT TO authenticated
    USING (
        id = auth.uid()
        OR public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador')
        OR rol IN ('oficial_sms', 'responsable')
    );

DROP POLICY IF EXISTS "perfiles_update_admin" ON public.perfiles;
CREATE POLICY "perfiles_update_admin" ON public.perfiles
    FOR UPDATE TO authenticated
    USING (public.obtener_mi_rol() = 'administrador')
    WITH CHECK (public.obtener_mi_rol() = 'administrador');

-- ----------------------------------------------------------------------------
-- Reportes (P-07: reportante solo ve sus propios reportes)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reportes_select_por_rol" ON public.reportes;
CREATE POLICY "reportes_select_por_rol" ON public.reportes
    FOR SELECT TO authenticated
    USING (
        public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador')
        OR reportante_id = auth.uid()
        OR (
            public.obtener_mi_rol() = 'responsable'
            AND public.es_responsable_de_reporte(reportes.id)
        )
    );

DROP POLICY IF EXISTS "reportes_insert_personal" ON public.reportes;
CREATE POLICY "reportes_insert_personal" ON public.reportes
    FOR INSERT TO authenticated
    WITH CHECK (
        reportante_id = auth.uid()
        AND public.obtener_mi_rol() IN ('reportante', 'oficial_sms', 'responsable', 'administrador')
    );

DROP POLICY IF EXISTS "reportes_update_oficial" ON public.reportes;
CREATE POLICY "reportes_update_oficial" ON public.reportes
    FOR UPDATE TO authenticated
    USING (public.obtener_mi_rol() IN ('oficial_sms', 'administrador'))
    WITH CHECK (public.obtener_mi_rol() IN ('oficial_sms', 'administrador'));

-- ----------------------------------------------------------------------------
-- Evaluaciones de riesgo (solo Oficial SMS / Admin crean o editan)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "evaluaciones_select" ON public.evaluaciones_riesgo;
CREATE POLICY "evaluaciones_select" ON public.evaluaciones_riesgo
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.reportes r WHERE r.id = evaluaciones_riesgo.reporte_id
        )
    );

DROP POLICY IF EXISTS "evaluaciones_write_oficial" ON public.evaluaciones_riesgo;
CREATE POLICY "evaluaciones_write_oficial" ON public.evaluaciones_riesgo
    FOR ALL TO authenticated
    USING (public.obtener_mi_rol() IN ('oficial_sms', 'administrador'))
    WITH CHECK (public.obtener_mi_rol() IN ('oficial_sms', 'administrador'));

-- ----------------------------------------------------------------------------
-- Acciones correctivas y preventivas
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "acciones_select_por_rol" ON public.acciones_correctivas;
CREATE POLICY "acciones_select_por_rol" ON public.acciones_correctivas
    FOR SELECT TO authenticated
    USING (
        public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador')
        OR responsable_id = auth.uid()
        OR public.es_reportante_de_reporte(acciones_correctivas.reporte_id)
    );

DROP POLICY IF EXISTS "acciones_insert_oficial" ON public.acciones_correctivas;
CREATE POLICY "acciones_insert_oficial" ON public.acciones_correctivas
    FOR INSERT TO authenticated
    WITH CHECK (public.obtener_mi_rol() IN ('oficial_sms', 'administrador'));

DROP POLICY IF EXISTS "acciones_update_oficial_o_responsable" ON public.acciones_correctivas;
CREATE POLICY "acciones_update_oficial_o_responsable" ON public.acciones_correctivas
    FOR UPDATE TO authenticated
    USING (
        public.obtener_mi_rol() IN ('oficial_sms', 'administrador')
        OR responsable_id = auth.uid()
    )
    WITH CHECK (
        public.obtener_mi_rol() IN ('oficial_sms', 'administrador')
        OR responsable_id = auth.uid()
    );

-- ----------------------------------------------------------------------------
-- Evidencias
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "evidencias_select" ON public.evidencias;
CREATE POLICY "evidencias_select" ON public.evidencias
    FOR SELECT TO authenticated
    USING (
        public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador')
        OR subido_por = auth.uid()
        OR (reporte_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.reportes r WHERE r.id = evidencias.reporte_id))
        OR (accion_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.acciones_correctivas a WHERE a.id = evidencias.accion_id))
    );

DROP POLICY IF EXISTS "evidencias_insert" ON public.evidencias;
CREATE POLICY "evidencias_insert" ON public.evidencias
    FOR INSERT TO authenticated
    WITH CHECK (
        subido_por = auth.uid()
        AND public.obtener_mi_rol() IN ('reportante', 'oficial_sms', 'responsable', 'administrador')
    );

-- ----------------------------------------------------------------------------
-- Notificaciones
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "notificaciones_select" ON public.notificaciones;
CREATE POLICY "notificaciones_select" ON public.notificaciones
    FOR SELECT TO authenticated
    USING (
        destinatario_id = auth.uid()
        OR public.obtener_mi_rol() IN ('oficial_sms', 'administrador')
    );

DROP POLICY IF EXISTS "notificaciones_insert" ON public.notificaciones;
CREATE POLICY "notificaciones_insert" ON public.notificaciones
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "notificaciones_update_leida" ON public.notificaciones;
CREATE POLICY "notificaciones_update_leida" ON public.notificaciones
    FOR UPDATE TO authenticated
    USING (destinatario_id = auth.uid())
    WITH CHECK (destinatario_id = auth.uid());

-- ----------------------------------------------------------------------------
-- Auditoría: INMUTABLE (solo lectura para Oficial SMS, Gerencia y Administrador)
-- Nadie puede hacer UPDATE ni DELETE sobre auditoria desde la API.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auditoria_select_autorizados" ON public.auditoria;
CREATE POLICY "auditoria_select_autorizados" ON public.auditoria
    FOR SELECT TO authenticated
    USING (public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador'));

-- ----------------------------------------------------------------------------
-- Endurecimiento de privilegios de funciones SECURITY DEFINER
-- (Rescatado y adaptado de la migración 0002 previa)
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.registrar_auditoria() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.generar_codigo_reporte() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_fn_estado_tras_evaluacion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_fn_estado_tras_accion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.obtener_mi_rol() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obtener_mi_rol() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.es_responsable_de_reporte(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_responsable_de_reporte(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.es_reportante_de_reporte(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_reportante_de_reporte(UUID) TO authenticated;


-- ============================================================================
-- SMS IASABEL - 04_storage_and_seed.sql
-- Bucket privado de evidencias + Catálogos iniciales del aeródromo Jacinto Lara
-- ============================================================================

-- 1. Crear bucket privado 'evidencias' (Etapa 5 del TEG)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'evidencias',
    'evidencias',
    FALSE,
    10485760, -- 10 MB por archivo
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Políticas de Storage para el bucket privado 'evidencias'
DROP POLICY IF EXISTS "storage_evidencias_upload" ON storage.objects;
CREATE POLICY "storage_evidencias_upload" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'evidencias'
        AND public.obtener_mi_rol() IN ('reportante', 'oficial_sms', 'responsable', 'administrador')
    );

DROP POLICY IF EXISTS "storage_evidencias_select" ON storage.objects;
CREATE POLICY "storage_evidencias_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'evidencias'
        AND (
            public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador', 'responsable')
            OR owner = auth.uid()
        )
    );

-- 2. Catálogo inicial de Áreas del Aeropuerto Internacional Jacinto Lara (pág. 22)
INSERT INTO public.areas (nombre, descripcion) VALUES
    ('Pista', 'Pista principal 09/27 y franjas de seguridad'),
    ('Calles de rodaje', 'Calles de rodaje alfa, bravo y accesos a pista'),
    ('Plataforma', 'Plataforma comercial, aviación general y puestos de estacionamiento'),
    ('SSEI', 'Servicio de Salvamento y Extinción de Incendios'),
    ('Terminal', 'Terminal de pasajeros, pasarelas y zonas de embarque'),
    ('Balizaje y Ayudas Visuales', 'Sistema de luces de pista, PAPI, señalización horizontal y vertical'),
    ('Otras', 'Instalaciones perimetrales, mantenimiento y áreas administrativas')
ON CONFLICT (nombre) DO NOTHING;

-- 3. Catálogo inicial de Tipos de Suceso (pág. 22)
INSERT INTO public.tipos_suceso (nombre, descripcion) VALUES
    ('Peligro', 'Condición u objeto que podría provocar un incidente o accidente de aviación (ej. FOD, fauna)'),
    ('Incidente', 'Suceso relacionado con la utilización de aeronaves o del aeródromo que afecte la seguridad'),
    ('Cuasi-incidente', 'Evento que pudo haber derivado en un incidente pero fue evitado a tiempo'),
    ('Condición insegura', 'Falla de infraestructura, señalización, balizaje o procedimiento operativo')
ON CONFLICT (nombre) DO NOTHING;
