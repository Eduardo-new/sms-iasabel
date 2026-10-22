-- Catálogos PROVISIONALES: confirmar o corregir con IASABEL / tutor.

insert into public.ubicaciones (nombre, tipo) values
  ('Pista', 'zona de movimiento'),
  ('Calles de rodaje', 'zona de movimiento'),
  ('Plataforma', 'zona de movimiento'),
  ('Edificio terminal', 'edificación'),
  ('Torre de control', 'edificación'),
  ('Estación de bomberos (SEI)', 'edificación'),
  ('Estacionamiento y vialidad de acceso', 'acceso'),
  ('Perímetro y cercado', 'perímetro'),
  ('Hangares', 'edificación')
on conflict (nombre) do nothing;

insert into public.departamentos (nombre) values
  ('Operaciones aeroportuarias'),
  ('Mantenimiento'),
  ('Bomberos (SEI)'),
  ('Seguridad de la aviación (AVSEC)'),
  ('Seguridad operacional (SMS)'),
  ('Administración')
on conflict (nombre) do nothing;

insert into public.categorias_peligro (nombre, descripcion) values
  ('Fauna', 'Presencia de aves u otros animales en zonas operacionales'),
  ('Balizaje y señalización', 'Luces, letreros o marcas dañadas o ausentes'),
  ('Objetos extraños (FOD)', 'Objetos sueltos en pista, calles de rodaje o plataforma'),
  ('Equipos de apoyo en tierra', 'Fallas o mal uso de vehículos y equipos en plataforma'),
  ('Pavimentos', 'Grietas, baches o deterioro en pista, rodaje o plataforma'),
  ('Incursión en pista', 'Presencia no autorizada de aeronaves, vehículos o personas en pista'),
  ('Derrames y combustible', 'Derrames o manejo inseguro de combustible y otros fluidos'),
  ('Infraestructura del terminal', 'Condiciones inseguras en edificios e instalaciones'),
  ('Vialidad y acceso', 'Condiciones inseguras en vías de acceso y estacionamientos'),
  ('Otros', 'Peligros que no encajan en otra categoría')
on conflict (nombre) do nothing;
