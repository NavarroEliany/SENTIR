@echo off
REM Doble clic para instalar (la primera vez) y encender el backend de SENTIR
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias, espere...
  call npm install
)
if not exist .env (
  echo FALTA el archivo .env con la conexion a Supabase. Copie .env.example como .env y complete DATABASE_URL.
  pause
  exit /b
)
start "" http://localhost:3000/api/v1/docs
npm start
pause
