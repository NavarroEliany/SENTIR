# SENTIR · Backend SOA

Backend de **SENTIR**, red ciudadana para situaciones de emergencia (UFPSO, Arquitectura Orientada a Servicios).
Atiende la ficha de articulación del Equipo 5 de Desarrollo Móvil: reporte y búsqueda de personas desaparecidas,
reporte de emergencias y consulta del estado de ambas.

## Arquitectura

```
App móvil ──► API Gateway :3000 (/api/v1, Swagger, Correlation ID, límite de peticiones)
                 ├──► Usuarios    :3001  ──► tabla usuario
                 ├──► Personas    :3002  ──► persona_reporte, foto_persona, persona_historial
                 ├──► Emergencias :3003  ──► emergencia, emergencia_victima, emergencia_riesgo
                 └──► Consulta    :3004  ──► (sin tablas) llama a Personas y Emergencias
                                             con Timeout, Retry, Circuit Breaker y Fallback
Base de datos: PostgreSQL en Supabase
```

| Tecnología | Uso |
|---|---|
| Node.js 18+ y Express 4 | Servicios REST |
| PostgreSQL (Supabase) | Persistencia |
| pg | Conexión a la base de datos |
| jsonwebtoken | Autenticación JWT |
| crypto (scrypt) | Hash de contraseñas |
| swagger-ui-express | Documentación OpenAPI en `/api/v1/docs` |

## Estructura de carpetas

```
sentir-backend/
├── gateway/            API Gateway y especificación OpenAPI (openapi.json)
├── services/
│   ├── usuarios/       Registro, login, perfil y administración
│   ├── personas/       Reportes de personas desaparecidas
│   ├── emergencias/    Reportes de emergencia
│   └── consulta/       Vistas de lectura (servicio compuesto)
├── shared/             Código común: config, BD, JWT, validaciones, resiliencia
├── database/           Scripts SQL (tablas y datos de prueba)
├── postman/            Colección de Postman
├── tests/              Pruebas de integración (npm test)
├── start-all.js        Arranca los 5 procesos con npm start
└── .env.example        Variables de entorno
```

## Cómo ejecutarlo (paso a paso)

### 1. Base de datos en Supabase
La base ya está creada en el proyecto **SENTIR** (`ztrucwmqebfkvljilxmq`) con las 7 tablas y los datos de prueba.
Solo hay que copiar la cadena de conexión: botón **Connect** (arriba en el panel) → **Session pooler** → URI.

Para recrearla desde cero en otro proyecto: **SQL Editor → New query**, pegar `database/01_esquema.sql` → **Run**,
y repetir con `database/02_datos_prueba.sql`. (El script 1 borra las tablas si ya existen.)

### 2. Configurar y arrancar

**Forma rápida en Windows:** con el archivo `.env` en la carpeta, doble clic en `INICIAR.bat`. Instala lo necesario, enciende los servicios y abre Swagger.

```bash
npm install
cp .env.example .env        # en Windows: copy .env.example .env
# editar .env y pegar la cadena de Supabase en DATABASE_URL (con la contraseña)
npm start
```
Deben salir cinco líneas como `Servicio Usuarios en http://localhost:3001` y `Swagger en http://localhost:3000/api/v1/docs`.

### 3. Probar
- **Swagger:** abrir http://localhost:3000/api/v1/docs → `POST /auth/login` → *Try it out* → *Execute* → copiar el `token` → botón **Authorize** → pegar.
- **Postman:** *Import* → `postman/SENTIR.postman_collection.json`. Ejecutar primero *Usuarios › POST /auth/login* (guarda el token solo).
- **Pruebas automáticas:** con `npm start` corriendo, en otra terminal `npm test`. Ejecuta 58 pruebas y guarda `tests/resultado-pruebas.md`.

Usuarios de prueba:

| Correo | Contraseña | Rol |
|---|---|---|
| admin@sentir.co | Admin123* | administrador |
| organismo@sentir.co | Organismo123* | organismo |
| ciudadano@sentir.co | Ciudadano123* | ciudadano |

### 4. Demostrar la resiliencia
1. Con todo corriendo, llamar `GET /consulta/inicio` (queda guardado).
2. Detener solo Personas: cerrar `npm start` y arrancar los demás por separado
   (`npm run usuarios`, `npm run emergencias`, `npm run consulta`, `npm run gateway`, cada uno en su terminal).
3. `GET /consulta/inicio` responde con `"datos_en_cache": true` (Fallback).
4. Llamar 5 veces `GET /consulta/personas`: responde 503 y `GET /consulta/estado-servicios` muestra `personas: OPEN` (Circuit Breaker).
5. Arrancar Personas (`npm run personas`), esperar 30 s y volver a consultar: el circuito pasa a `CLOSED`.

## Endpoints

| Servicio | Método y ruta | Rol |
|---|---|---|
| Usuarios | POST /auth/registro | Público |
| Usuarios | POST /auth/login | Público |
| Usuarios | GET, PUT /usuarios/me | Autenticado |
| Usuarios | GET /usuarios | Administrador |
| Usuarios | POST /organismos | Administrador |
| Usuarios | PUT /usuarios/{id}/estado | Administrador |
| Usuarios | DELETE /usuarios/{id} | Administrador |
| Personas | POST /personas | Autenticado |
| Personas | GET /personas/mis-reportes | Autenticado |
| Personas | GET /personas/pendientes | Organismo |
| Personas | GET, PUT, DELETE /personas/{id} | Según dueño y estado |
| Personas | POST /personas/{id}/fotos | Dueño u organismo |
| Personas | POST /personas/{id}/seguimiento | Dueño u organismo |
| Personas | PUT /personas/{id}/validacion | Organismo |
| Personas | PUT /personas/{id}/estado | Organismo |
| Emergencias | POST /emergencias | Autenticado |
| Emergencias | GET /emergencias/pendientes | Organismo |
| Emergencias | GET /emergencias/{id} | Autenticado |
| Emergencias | PUT /emergencias/{id}/estado | Organismo |
| Emergencias | PUT /emergencias/{id}/victimas | Organismo |
| Emergencias | DELETE /emergencias/{id} | Administrador |
| Consulta | GET /consulta/personas | Autenticado |
| Consulta | GET /consulta/emergencias | Autenticado |
| Consulta | GET /consulta/inicio | Autenticado |
| Consulta | GET /consulta/estado-servicios | Público |
| Gateway | GET /catalogos, GET /health | Público |

Endpoints internos (solo entre servicios, con `x-internal-key`): `GET /internal/publicados` (Personas) y `GET /internal/vigentes` (Emergencias).

## Formato de errores

```json
{ "codigo": "VALIDACION", "mensaje": "Hay campos inválidos",
  "detalles": [ { "campo": "edad", "error": "Debe ser mayor o igual a 0" } ],
  "correlation_id": "c1f7d0e2-8a41-4d3b-9b52-7e0c6a9f1d22" }
```

## Pendiente (fase 2)
Servicio Centros (centros de acopio y censo), coincidencias con el censo, bus de eventos (RabbitMQ),
notificaciones push, alerta de auxilio con ubicación en tiempo real y subida de fotos como archivo (hoy se registra la URL).
