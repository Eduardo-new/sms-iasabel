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
