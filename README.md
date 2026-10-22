# SMS IASABEL

Sistema web para la gestión de la seguridad operacional mediante la evaluación y seguimiento de riesgos en el Instituto Autónomo de Servicios de Aeropuertos Bolivarianos del Estado Lara (IASABEL), Barquisimeto, Estado Lara.

Trabajo especial de grado, UNEFA.

## Estado

Fase de diseño y documentación. Base de datos prevista en Supabase (PostgreSQL).

## Marco normativo

- OACI Anexo 19 y Doc. 9859 (Manual de gestión de la seguridad operacional)
- RAV-05
- Requisitos de auditoría del INAC

## Módulos

1. Captura de reportes
2. Almacenamiento de datos
3. Visualización tabular
4. Tableros gráficos
5. Archivo histórico
6. Gestión de usuarios

## Contenido del repositorio

| Ruta | Descripción |
| --- | --- |
| `docs/modelo-datos.md` | Modelo entidad-relación, supuestos por confirmar y bitácora de cambios |
| `supabase/migrations/0001_esquema_inicial.sql` | Esquema inicial: tablas, catálogos, auditoría y políticas RLS |
