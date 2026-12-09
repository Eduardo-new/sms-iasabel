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
