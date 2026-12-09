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
