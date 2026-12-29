import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendRoot = path.join(root, 'backend');
const apiUrl = 'http://127.0.0.1:3001/auth/me';
const apiRunner = path.join(backendRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const viteRunner = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const children = [];
let shuttingDown = false;

async function apiIsReady() {
  try {
    const response = await fetch(apiUrl, { signal: AbortSignal.timeout(900) });
    return response.status > 0;
  } catch {
    return false;
  }
}

function stopAll(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill();
  }
  process.exitCode = exitCode;
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

async function main() {
  if (await apiIsReady()) {
    console.log('[dev] API já está respondendo em http://localhost:3001.');
  } else {
    console.log('[dev] Iniciando a API em http://localhost:3001...');
    const api = spawn(process.execPath, [apiRunner, 'watch', 'src/server.ts'], {
      cwd: backendRoot,
      stdio: 'inherit',
    });
    children.push(api);
    api.on('error', (error) => {
      console.error(`[dev] Não foi possível iniciar a API: ${error.message}`);
      stopAll(1);
    });
    api.on('exit', (code) => {
      if (!shuttingDown && code !== 0) stopAll(code ?? 1);
    });

    let ready = false;
    for (let attempt = 0; attempt < 60 && !shuttingDown; attempt += 1) {
      ready = await apiIsReady();
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (shuttingDown) return;
    if (!ready) {
      console.error('[dev] A API não respondeu após 30 segundos; veja o erro do backend acima.');
      stopAll(1);
      return;
    }
    console.log('[dev] API pronta. Iniciando o frontend...');
  }

  if (shuttingDown) return;
  const frontend = spawn(process.execPath, [viteRunner, '--host', '0.0.0.0', '--port', '5173', '--strictPort'], {
    cwd: root,
    stdio: 'inherit',
  });
  children.push(frontend);
  frontend.on('error', (error) => {
    console.error(`[dev] Não foi possível iniciar o frontend: ${error.message}`);
    stopAll(1);
  });
  frontend.on('exit', (code) => stopAll(code ?? 0));
}

void main();
