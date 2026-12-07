#!/bin/sh
# Instala (la primera vez) y enciende el backend de SENTIR (Mac/Linux)
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
[ -f .env ] || { echo "Falta el archivo .env (copie .env.example como .env)"; exit 1; }
echo "Abra http://localhost:3000/api/v1/docs"
npm start
