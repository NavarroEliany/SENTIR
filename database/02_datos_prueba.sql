-- =====================================================================
-- SENTIR - Script 2: datos de prueba (ejecutar después del script 1)
-- Usuarios de prueba (correo / contraseña):
--   admin@sentir.co      / Admin123*      (administrador)
--   organismo@sentir.co  / Organismo123*  (organismo - Defensa Civil Ocaña)
--   ciudadano@sentir.co  / Ciudadano123*  (ciudadano)
-- =====================================================================

insert into usuario (nombres, apellidos, telefono, correo, clave_hash, rol, organismo, acepta_tratamiento_datos) values
('Admin', 'SENTIR', '3000000000', 'admin@sentir.co',
 'scrypt$73dacb9644a337ddbfc24cbe36d3ecdd$299cf128bb6b2767d80efde327c86057682d7a41cb832938e54696006acd6454ead36ff2a28281903cd6ebbe7e2f17130d31cadd18e27816c529883b9f031608',
 'administrador', null, true),
('Laura', 'Quintero', '3011111111', 'organismo@sentir.co',
 'scrypt$ed152e78c5e327949441df34e1712bb3$d054858208333579ef3e5aafd3b06f3f3df9c1b5929ba9e97b7b291a24754ca4039dcdd14a64dc5c055ce0404b2627f355300568574507b6e0d337aba0bdabc2',
 'organismo', 'Defensa Civil Ocaña', true),
('Luis', 'Mendoza', '3001234567', 'ciudadano@sentir.co',
 'scrypt$3e3bc18121b088693579171e696d23c7$e09dc0032fd47c5eaf2d2b6d91a6e06c3706cbde86a78e914bcbe80bb1e65cf1b1e8af282390551c7dfb49c1ae10b5fb2b0a5ab10f1aa78c0e36dc96524fcabb',
 'ciudadano', null, true);

-- Reportes de personas (reportados por el ciudadano id 3, validados por el organismo id 2)
insert into persona_reporte (nombre, nombre_normalizado, edad, documento, zona_barrio, fecha_ultimo_avistamiento,
  hora_ultimo_avistamiento, descripcion, id_reportante, nombre_reportante, contacto_nombre, contacto_telefono,
  estado_publicacion, estado_busqueda, lugar_localizacion, validado_por) values
('Carlos Mendoza', 'carlos mendoza', 67, '19482330', 'San Diego', current_date - 1, '08:00',
 'Camisa azul y gorra gris. Se alejó caminando del punto de encuentro.', 3, 'Luis Mendoza', 'Luis Mendoza', '3001234567',
 'publicado', 'en_busqueda', null, 2),
('Valentina Ruiz', 'valentina ruiz', 24, '1020774114', 'La Primavera', current_date - 2, '19:00',
 'Chaqueta negra, cabello largo.', 3, 'Luis Mendoza', 'Luis Mendoza', '3001234567',
 'publicado', 'localizada', 'Coliseo El Roble', 2),
('Andrés Peña', 'andres pena', 15, null, 'El Llanito', current_date, '06:30',
 'Uniforme del colegio, morral rojo.', 3, 'Luis Mendoza', 'Luis Mendoza', '3001234567',
 'pendiente_validacion', 'en_busqueda', null, null);

insert into foto_persona (id_reporte, url, orden) values
(1, 'https://ejemplo.com/fotos/per-001-1.jpg', 1),
(2, 'https://ejemplo.com/fotos/per-002-1.jpg', 1);

insert into persona_historial (id_reporte, tipo_evento, estado_anterior, estado_nuevo, nota, id_usuario, nombre_usuario) values
(1, 'creado', null, 'pendiente_validacion', null, 3, 'Luis Mendoza'),
(1, 'validado', 'pendiente_validacion', 'publicado', null, 2, 'Laura Quintero'),
(2, 'creado', null, 'pendiente_validacion', null, 3, 'Luis Mendoza'),
(2, 'validado', 'pendiente_validacion', 'publicado', null, 2, 'Laura Quintero'),
(2, 'localizada', 'en_busqueda', 'localizada', 'A salvo en el Coliseo El Roble.', 2, 'Laura Quintero'),
(3, 'creado', null, 'pendiente_validacion', null, 3, 'Luis Mendoza');

-- Emergencias
insert into emergencia (id_reportante, nombre_reportante, tipo, descripcion, fecha_evento, hora_evento,
  latitud, longitud, zona_barrio, estado, validado_por) values
(2, 'Laura Quintero', 'deslizamiento', 'Cayó parte del talud sobre la vía.', current_date, '07:40',
 8.237800, -73.356000, 'Zona oriental', 'activa', 2),
(3, 'Luis Mendoza', 'inundacion', 'La quebrada se salió en el barrio.', current_date, '05:15',
 8.245100, -73.351200, 'El Llanito', 'reportada', null);

insert into emergencia_victima (id_emergencia, estado, cantidad) values
(1, 'heridas', 3), (1, 'atrapadas', 2), (2, 'ilesas', 10);

insert into emergencia_riesgo (id_emergencia, riesgo) values
(1, 'restriccion_via'), (1, 'riesgo_derrumbe'), (2, 'creciente_quebrada');
