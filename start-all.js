// Arranca el gateway y los 4 servicios con un solo comando: npm start
// (cada uno es un proceso independiente, como en una arquitectura SOA)
const { spawn } = require('child_process');
const path = require('path');

const procesos = [
  ['usuarios', 'services/usuarios/index.js'],
  ['personas', 'services/personas/index.js'],
  ['emergencias', 'services/emergencias/index.js'],
  ['consulta', 'services/consulta/index.js'],
  ['gateway', 'gateway/index.js']
];

const hijos = procesos.map(([nombre, archivo]) => {
  const p = spawn(process.execPath, [path.join(__dirname, archivo)], { stdio: 'inherit' });
  p.on('exit', (code) => console.log(`[${nombre}] terminó con código ${code}`));
  return p;
});

process.on('SIGINT', () => { hijos.forEach((p) => p.kill()); process.exit(0); });
