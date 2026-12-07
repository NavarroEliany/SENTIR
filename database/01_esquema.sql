-- =====================================================================
-- SENTIR - Backend SOA
-- Script 1: creación de tablas (PostgreSQL / Supabase)
-- Ejecutar en Supabase > SQL Editor > New query > Run
-- Cada servicio es dueño de sus tablas y solo él las consulta:
--   Usuarios    -> usuario
--   Personas    -> persona_reporte, foto_persona, persona_historial
--   Emergencias -> emergencia, emergencia_victima, emergencia_riesgo
--   Consulta    -> no tiene tablas (lee de Personas y Emergencias por API)
-- =====================================================================

drop table if exists emergencia_riesgo, emergencia_victima, emergencia,
  persona_historial, foto_persona, persona_reporte, usuario cascade;

-- ---------------------------------------------------------------------
-- Servicio USUARIOS
-- ---------------------------------------------------------------------
create table usuario (
  id_usuario               bigint generated always as identity primary key,
  nombres                  varchar(80)  not null,
  apellidos                varchar(80)  not null,
  telefono                 varchar(15)  not null,
  correo                   varchar(120) not null unique,
  clave_hash               text         not null,
  rol                      varchar(15)  not null default 'ciudadano'
                           check (rol in ('ciudadano','organismo','administrador')),
  organismo                varchar(120),
  estado                   varchar(10)  not null default 'activo'
                           check (estado in ('activo','bloqueado')),
  acepta_tratamiento_datos boolean      not null default false,
  fecha_registro           timestamptz  not null default now()
);

-- ---------------------------------------------------------------------
-- Servicio PERSONAS
-- ---------------------------------------------------------------------
create table persona_reporte (
  id_reporte                bigint generated always as identity primary key,
  codigo                    text generated always as ('PER-' || lpad(id_reporte::text, 3, '0')) stored,
  nombre                    varchar(120) not null,
  nombre_normalizado        varchar(120) not null,
  edad                      smallint     not null check (edad between 0 and 120),
  documento                 varchar(20),
  zona_barrio               varchar(120) not null,
  fecha_ultimo_avistamiento date         not null,
  hora_ultimo_avistamiento  time         not null,
  descripcion               text         not null,
  id_reportante             bigint       not null,   -- id del servicio Usuarios (no es FK: otra base)
  nombre_reportante         varchar(160) not null,
  contacto_nombre           varchar(120) not null,
  contacto_telefono         varchar(15)  not null,
  estado_publicacion        varchar(25)  not null default 'pendiente_validacion'
                            check (estado_publicacion in ('pendiente_validacion','publicado','rechazado')),
  motivo_rechazo            text,
  estado_busqueda           varchar(15)  not null default 'en_busqueda'
                            check (estado_busqueda in ('en_busqueda','localizada')),
  lugar_localizacion        varchar(160),
  validado_por              bigint,
  idempotency_key           varchar(64)  unique,
  fecha_registro            timestamptz  not null default now(),
  fecha_actualizacion       timestamptz  not null default now()
);
create index idx_persona_estado on persona_reporte (estado_publicacion, estado_busqueda);
create index idx_persona_nombre on persona_reporte (nombre_normalizado);

create table foto_persona (
  id_foto      bigint generated always as identity primary key,
  id_reporte   bigint not null references persona_reporte (id_reporte) on delete cascade,
  url          text   not null,
  orden        smallint not null check (orden between 1 and 3),
  fecha_subida timestamptz not null default now(),
  unique (id_reporte, orden)
);

create table persona_historial (
  id_evento       bigint generated always as identity primary key,
  id_reporte      bigint not null references persona_reporte (id_reporte) on delete cascade,
  tipo_evento     varchar(30) not null
                  check (tipo_evento in ('creado','editado','validado','rechazado','foto_agregada',
                                         'informacion_agregada','localizada')),
  estado_anterior varchar(25),
  estado_nuevo    varchar(25),
  nota            text,
  id_usuario      bigint not null,
  nombre_usuario  varchar(160) not null,
  fecha_hora      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Servicio EMERGENCIAS
-- ---------------------------------------------------------------------
create table emergencia (
  id_emergencia       bigint generated always as identity primary key,
  codigo              text generated always as ('EME-' || lpad(id_emergencia::text, 3, '0')) stored,
  id_reportante       bigint       not null,
  nombre_reportante   varchar(160) not null,
  tipo                varchar(30)  not null
                      check (tipo in ('deslizamiento','inundacion','avenida_torrencial','incendio_forestal',
                                      'incendio_estructural','sismo','vendaval','colapso_estructural',
                                      'accidente_transito','otro')),
  descripcion         text,
  fecha_evento        date         not null,
  hora_evento         time         not null,
  latitud             numeric(9,6) not null check (latitud between -90 and 90),
  longitud            numeric(9,6) not null check (longitud between -180 and 180),
  zona_barrio         varchar(120),
  estado              varchar(12)  not null default 'reportada'
                      check (estado in ('reportada','activa','controlada','cerrada','descartada')),
  validado_por        bigint,
  idempotency_key     varchar(64)  unique,
  fecha_registro      timestamptz  not null default now(),
  fecha_actualizacion timestamptz  not null default now()
);
create index idx_emergencia_estado on emergencia (estado);

create table emergencia_victima (
  id_emergencia bigint not null references emergencia (id_emergencia) on delete cascade,
  estado        varchar(15) not null
                check (estado in ('ilesas','heridas','atrapadas','desaparecidas','fallecidas')),
  cantidad      integer not null check (cantidad >= 0),
  primary key (id_emergencia, estado)
);

create table emergencia_riesgo (
  id_emergencia bigint not null references emergencia (id_emergencia) on delete cascade,
  riesgo        varchar(25) not null
                check (riesgo in ('riesgo_derrumbe','restriccion_via','creciente_quebrada','corte_energia',
                                  'fuga_gas','contaminacion_agua','otro')),
  primary key (id_emergencia, riesgo)
);

-- ---------------------------------------------------------------------
-- Seguridad en Supabase: se activa RLS sin políticas para que las tablas
-- NO queden expuestas por la API pública de Supabase (anon key).
-- Los servicios se conectan con el usuario postgres, que no se ve afectado.
-- ---------------------------------------------------------------------
alter table usuario            enable row level security;
alter table persona_reporte    enable row level security;
alter table foto_persona       enable row level security;
alter table persona_historial  enable row level security;
alter table emergencia         enable row level security;
alter table emergencia_victima enable row level security;
alter table emergencia_riesgo  enable row level security;
