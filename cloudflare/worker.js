import { Container } from '@cloudflare/containers';

const environmentKeys = [
  'APP_ORIGIN', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY', 'GITHUB_TOKEN', 'GITHUB_OWNER',
  'GITHUB_REPO', 'GITHUB_BRANCH', 'GITHUB_FOLDER',
  'MEDIA_SIGNING_SECRET', 'MAX_UPLOAD_MB'
];

export class VideoContainer extends Container {
  defaultPort = 3000;

  constructor(ctx, env) {
    super(ctx, env);
    this.envVars = Object.fromEntries(environmentKeys
      .filter(key => typeof env[key] === 'string')
      .map(key => [key, env[key]]));
  }
}

export default {
  fetch(request, env) {
    const headers = new Headers(request.headers);
    headers.delete('X-Forwarded-For');
    const clientIp = headers.get('CF-Connecting-IP');
    if (clientIp) headers.set('X-Forwarded-For', clientIp);
    headers.set('X-Forwarded-Proto', new URL(request.url).protocol.slice(0, -1));
    return env.VIDEO_CONTAINER.getByName('primary').fetch(new Request(request, { headers }));
  }
};
