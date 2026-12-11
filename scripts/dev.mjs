// Starts backend (tsx watch) and frontend (Vite) together for development.
import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const run = (name, args) => {
  const child = spawn(isWin ? 'npm.cmd' : 'npm', ['run', ...args], { stdio: 'inherit', shell: isWin });
  child.on('exit', (code) => {
    console.log(`[dev] ${name} beendet (${code})`);
    process.exit(code ?? 0);
  });
  return child;
};

const children = [run('server', ['dev:server']), run('client', ['dev:client'])];
const stop = () => children.forEach((c) => c.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
