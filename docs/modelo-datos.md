# Modelo de datos del SMS de IASABEL

Versión 0.1, actualizado el 22 de octubre de 2026. Borrador de trabajo: se ajusta con cada corrección y cada cambio queda en la bitácora al final.

## Diagrama entidad-relación

```mermaid
erDiagram
  ROLES ||--o{ USUARIOS : "tiene"
  DEPARTAMENTOS ||--o{ USUARIOS : "pertenece"
  USUARIOS ||--o{ REPORTES_PELIGRO : "registra"
  UBICACIONES ||--o{ REPORTES_PELIGRO : "ocurre en"
  CATEGORIAS_PELIGRO ||--o{ REPORTES_PELIGRO : "clasifica"
  REPORTES_PELIGRO ||--o{ ADJUNTOS : "incluye"
  REPORTES_PELIGRO ||--o{ EVALUACIONES_RIESGO : "se evalua"
  USUARIOS ||--o{ EVALUACIONES_RIESGO : "evalua"
  PROBABILIDADES ||--o{ EVALUACIONES_RIESGO : "asigna"
  SEVERIDADES ||--o{ EVALUACIONES_RIESGO : "asigna"
  EVALUACIONES_RIESGO ||--o{ ACCIONES_MITIGACION : "genera"
  USUARIOS ||--o{ ACCIONES_MITIGACION : "responsable de"
  ACCIONES_MITIGACION ||--o{ SEGUIMIENTOS : "registra avance"
  USUARIOS ||--o{ SEGUIMIENTOS : "redacta"
  USUARIOS ||--o{ NOTIFICACIONES : "recibe"
  USUARIOS ||--o{ AUDITORIA_LOG : "actua"

  ROLES {
    int id PK
    text nombre
    text descripcion
  }
  DEPARTAMENTOS {
    int id PK
    text nombre
  }
  USUARIOS {
    uuid id PK
    text nombre_completo
    text cedula
    text correo
    text cargo
    int rol_id FK
    int departamento_id FK
    bool activo
  }
  UBICACIONES {
    int id PK
    text nombre
    text tipo
  }
  CATEGORIAS_PELIGRO {
    int id PK
    text nombre
    text descripcion
  }
  REPORTES_PELIGRO {
    uuid id PK
    text codigo
    timestamptz fecha_evento
    uuid reportante_id FK
    bool anonimo
    int ubicacion_id FK
    int categoria_id FK
    text descripcion
    text estado
    timestamptz archivado_en
  }
  ADJUNTOS {
    uuid id PK
    uuid reporte_id FK
    text ruta_archivo
    text tipo_mime
  }
  PROBABILIDADES {
    int id PK
    int valor
    text descripcion
  }
  SEVERIDADES {
    int id PK
    text letra
    text descripcion
  }
  EVALUACIONES_RIESGO {
    uuid id PK
    uuid reporte_id FK
    int probabilidad_id FK
    int severidad_id FK
    text indice_riesgo
    text nivel_tolerabilidad
    uuid evaluador_id FK
    timestamptz fecha
  }
  ACCIONES_MITIGACION {
    uuid id PK
    uuid evaluacion_id FK
    text descripcion
    uuid responsable_id FK
    date fecha_limite
    text estado
    timestamptz cerrada_en
  }
  SEGUIMIENTOS {
    uuid id PK
    uuid accion_id FK
    uuid usuario_id FK
    text comentario
    int avance_pct
    timestamptz fecha
  }
  NOTIFICACIONES {
    uuid id PK
    uuid usuario_id FK
    text mensaje
    bool leida
    timestamptz fecha
  }
  AUDITORIA_LOG {
    uuid id PK
    uuid usuario_id FK
    text accion
    text tabla
    uuid registro_id
    jsonb datos_anteriores
    jsonb datos_nuevos
    timestamptz fecha
  }
```

## Entidades por módulo

| Módulo | Entidades | Nota de diseño |
| --- | --- | --- |
| Captura de reportes | `reportes_peligro`, `adjuntos`, `categorias_peligro`, `ubicaciones` | El reporte puede ser anónimo; el código se genera por secuencia (ej. RP-2026-0001). |
| Almacenamiento | todas las tablas | Supabase con políticas RLS por rol; archivos en Storage. |
| Evaluación de riesgos | `evaluaciones_riesgo`, `probabilidades`, `severidades` | El índice (ej. 4B) y su tolerabilidad se derivan de la matriz de riesgo. |
| Seguimiento | `acciones_mitigacion`, `seguimientos`, `notificaciones` | Cada acción tiene responsable, fecha límite y avances en el tiempo. |
| Visualización y tableros | vistas SQL sobre reportes, evaluaciones y acciones | Sin tablas propias; se calculan con vistas. |
| Archivo histórico | `reportes_peligro.archivado_en` | Un reporte cerrado se archiva, nunca se borra. |
| Usuarios y trazabilidad | `usuarios`, `roles`, `departamentos`, `auditoria_log` | El log guarda valor anterior y nuevo de cada cambio, requisito de auditoría. |

## Supuestos por confirmar

- [ ] Roles: administrador, gerente de seguridad operacional, supervisor, reportante y auditor.
- [ ] Matriz de riesgo 5×5 (probabilidad 1–5, severidad A–E) del Doc. 9859. La tolerabilidad del esquema inicial usa una regla simplificada por producto de valores (ver migración).
- [ ] Estados del reporte: recibido, en evaluación, en mitigación, cerrado, archivado.
- [ ] Departamentos reales de IASABEL y listado de ubicaciones del aeropuerto.
- [ ] Categorías de peligro a usar como catálogo inicial.
- [ ] Si la primera versión incluye auditorías internas como entidad propia.

## Bitácora de cambios

| Versión | Cambio |
| --- | --- |
| 0.1 | Modelo inicial con 14 entidades, derivado del alcance de seis módulos. Primer esquema SQL en `supabase/migrations/0001_esquema_inicial.sql`. |
