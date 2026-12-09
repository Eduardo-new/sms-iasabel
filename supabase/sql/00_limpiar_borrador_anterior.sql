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
