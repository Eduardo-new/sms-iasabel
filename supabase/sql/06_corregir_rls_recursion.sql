-- ============================================================================
-- SMS IASABEL - 06_corregir_rls_recursion.sql
-- Corrige la recursión cruzada RLS (error 42P17) entre reportes y acciones
-- y asigna los roles a los usuarios ya creados en Authentication.
-- ============================================================================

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

REVOKE EXECUTE ON FUNCTION public.es_responsable_de_reporte(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_responsable_de_reporte(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.es_reportante_de_reporte(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_reportante_de_reporte(UUID) TO authenticated;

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

DROP POLICY IF EXISTS "acciones_select_por_rol" ON public.acciones_correctivas;
CREATE POLICY "acciones_select_por_rol" ON public.acciones_correctivas
    FOR SELECT TO authenticated
    USING (
        public.obtener_mi_rol() IN ('oficial_sms', 'gerencia', 'administrador')
        OR responsable_id = auth.uid()
        OR public.es_reportante_de_reporte(acciones_correctivas.reporte_id)
    );

-- Asignar roles a los perfiles ya registrados (si existen)
UPDATE public.perfiles
SET nombre = 'Eduardo Rodríguez', cargo = 'Administrador de Sistemas SMS', rol = 'administrador',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Otras' LIMIT 1)
WHERE correo = 'admin@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Ing. Carlos Mendoza', cargo = 'Oficial de Seguridad Operacional (SMS)', rol = 'oficial_sms',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Otras' LIMIT 1)
WHERE correo = 'oficial@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Luis Pérez', cargo = 'Operador de Plataforma', rol = 'reportante',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Plataforma' LIMIT 1)
WHERE correo = 'reportante@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Téc. Jorge Alvarado', cargo = 'Jefe de Mantenimiento de Campo Aéreo', rol = 'responsable',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Balizaje y Ayudas Visuales' LIMIT 1)
WHERE correo = 'responsable@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Lic. Ana Morales', cargo = 'Gerente General de Operaciones', rol = 'gerencia',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Otras' LIMIT 1)
WHERE correo = 'gerencia@iasabel.gob.ve';

SELECT nombre, correo, rol, cargo, activo FROM public.perfiles ORDER BY rol;
