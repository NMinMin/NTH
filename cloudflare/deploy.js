import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const args = [wrangler, 'deploy', ...process.argv.slice(2)];
let tempDirectory;

try {
 if (process.env.WORKERS_CI) {
  const required = [
   'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
   'GITHUB_TOKEN', 'GITHUB_OWNER', 'GITHUB_REPO', 'MEDIA_SIGNING_SECRET', 'APP_ORIGIN'
  ];
  const missing = required.filter(name => !process.env[name]?.trim());
  if (missing.length) throw new Error('Missing Cloudflare Build variables: ' + missing.join(', '));

  const optional = ['GITHUB_BRANCH', 'GITHUB_FOLDER'].filter(name => process.env[name]?.trim());
  const bindings = Object.fromEntries([...required, ...optional].map(name => [name, process.env[name]]));
  tempDirectory = mkdtempSync(join(tmpdir(), 'nth-worker-'));
  const secretsFile = join(tempDirectory, 'bindings.json');
  writeFileSync(secretsFile, JSON.stringify(bindings), {mode:0o600});
  args.push('--secrets-file', secretsFile);
 }

 const result = spawnSync(process.execPath, args, {
  stdio:'inherit',
  env:{...process.env, WRANGLER_LOG:'info', WRANGLER_LOG_SANITIZE:'true'}
 });
 if (result.error) throw result.error;
 process.exitCode = result.status ?? 1;
} catch (error) {
 console.error(error.message);
 process.exitCode = 1;
} finally {
 if (tempDirectory) rmSync(tempDirectory, {recursive:true});
}
