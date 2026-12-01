import {DurableObject} from 'cloudflare:workers';
import {httpServerHandler} from 'cloudflare:node';
import {createServer} from 'node:http';
import {createApp} from '../server/app.js';
import {useGitHubTransport} from '../server/github.js';

// Retain the previous class for existing migration history.
export class VideoContainer extends DurableObject {}

// Keep writes and folder deletion in one instance, including across concurrent requests.
export class VideoApi extends DurableObject {
 constructor(ctx, env) {
  super(ctx, env);
  const github = env.GITHUB_REQUESTS.getByName('github');
  useGitHubTransport((url, options) => github.fetch(url, options));
  this.api = createApp({edge:true}).then(app => httpServerHandler(createServer(app)));
 }

 async fetch(request) {
  return (await this.api).fetch(request);
 }
}

// Each GitHub operation runs as a separate internal subrequest so large
// downloads and folder deletion stay within the Workers Free outbound limit.
export class GitHubRequests extends DurableObject {
 fetch(request) {
  if (new URL(request.url).origin !== 'https://api.github.com') {
   return new Response(null, {status:400});
  }
  return fetch(request, {redirect:'error'});
 }
}

export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) {
   if (url.pathname === '/api/health') {
    const required = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
     'GITHUB_TOKEN', 'GITHUB_OWNER', 'GITHUB_REPO', 'MEDIA_SIGNING_SECRET', 'APP_ORIGIN'];
    if (required.some(key => !env[key])) {
     return Response.json({ok:false}, {status:503});
    }
   }
   const headers = new Headers(request.headers);
   headers.delete('X-Forwarded-For');
   const clientIp = headers.get('CF-Connecting-IP');
   if (clientIp) headers.set('X-Forwarded-For', clientIp);
   headers.set('X-Forwarded-Proto', url.protocol.slice(0, -1));
   return env.VIDEO_API.getByName('primary').fetch(new Request(request, {headers}));
  }

  const watch = /^\/watch(?:\/folder)?\/?$/.test(url.pathname);
  if (watch) url.pathname = '/watch.html';
  else if (url.pathname === '/') url.pathname = '/index.html';
  const response = await env.ASSETS.fetch(new Request(url, request));
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Content-Security-Policy', "default-src 'self'; connect-src 'self' " +
   new URL(env.SUPABASE_URL || request.url).origin + "; media-src 'self' blob:; img-src 'self' blob: data:; " +
   "frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (watch) headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, {status:response.status, headers});
 }
};
