import {cp, copyFile, mkdir} from 'node:fs/promises';

const output = new URL('../.wrangler/assets/', import.meta.url);
await cp(new URL('../public/', import.meta.url), output, {recursive:true});
await mkdir(new URL('vendor/', output), {recursive:true});
await copyFile(new URL('../node_modules/@supabase/supabase-js/dist/umd/supabase.js', import.meta.url),
 new URL('vendor/supabase.js', output));
