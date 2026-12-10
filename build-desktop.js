const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function dereferenceSymlinks(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const stat = fs.lstatSync(fullPath);
    if (stat.isSymbolicLink()) {
      const targetPath = fs.realpathSync(fullPath);
      try {
        fs.unlinkSync(fullPath);
      } catch {
        fs.rmdirSync(fullPath);
      }
      fs.cpSync(targetPath, fullPath, { recursive: true, dereference: true });
    } else if (stat.isDirectory()) {
      dereferenceSymlinks(fullPath);
    }
  }
}

async function buildDesktop() {
  console.log('Compilando Next.js en modo standalone...');
  execSync('npm run build', { stdio: 'inherit' });

  const standaloneDir = path.join(__dirname, '.next', 'standalone');
  const publicDir = path.join(__dirname, 'public');
  const staticDir = path.join(__dirname, '.next', 'static');

  console.log('Resolviendo symlinks en standalone...');
  dereferenceSymlinks(standaloneDir);

  console.log('Copiando archivos estáticos...');
  
  if (fs.existsSync(publicDir)) {
    fs.cpSync(publicDir, path.join(standaloneDir, 'public'), { recursive: true });
  }
  
  if (fs.existsSync(staticDir)) {
    fs.cpSync(staticDir, path.join(standaloneDir, '.next', 'static'), { recursive: true });
  }

  // Copiamos archivos de entorno (.env y .env.local) si existen
  for (const envFile of ['.env', '.env.local']) {
    const srcEnv = path.join(__dirname, envFile);
    if (fs.existsSync(srcEnv)) {
      fs.cpSync(srcEnv, path.join(standaloneDir, envFile));
    }
  }

  console.log('Preparación terminada. Listo para empaquetar con Electron.');
}

buildDesktop().catch(err => {
  console.error(err);
  process.exit(1);
});
