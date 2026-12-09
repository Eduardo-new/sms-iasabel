-- ============================================================================
-- SMS IASABEL - 05_asignar_roles_usuarios.sql
-- Ejecutar DESPUÉS de crear los 5 usuarios en Authentication -> Users
-- (con "Auto Confirm User" activado).
-- ============================================================================

UPDATE public.perfiles
SET nombre = 'Eduardo Rodríguez',
    cargo  = 'Administrador de Sistemas SMS',
    rol    = 'administrador',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Otras' LIMIT 1)
WHERE correo = 'admin@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Ing. Carlos Mendoza',
    cargo  = 'Oficial de Seguridad Operacional (SMS)',
    rol    = 'oficial_sms',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Otras' LIMIT 1)
WHERE correo = 'oficial@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Luis Pérez',
    cargo  = 'Operador de Plataforma',
    rol    = 'reportante',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Plataforma' LIMIT 1)
WHERE correo = 'reportante@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Téc. Jorge Alvarado',
    cargo  = 'Jefe de Mantenimiento de Campo Aéreo',
    rol    = 'responsable',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Balizaje y Ayudas Visuales' LIMIT 1)
WHERE correo = 'responsable@iasabel.gob.ve';

UPDATE public.perfiles
SET nombre = 'Lic. Ana Morales',
    cargo  = 'Gerente General de Operaciones',
    rol    = 'gerencia',
    area_id = (SELECT id FROM public.areas WHERE nombre = 'Otras' LIMIT 1)
WHERE correo = 'gerencia@iasabel.gob.ve';

-- Verificar perfiles y roles asignados
SELECT nombre, correo, rol, cargo, activo FROM public.perfiles ORDER BY rol;
