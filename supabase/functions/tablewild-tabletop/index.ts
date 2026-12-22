import { database } from './database.js';
import { handler } from './service.js';

const project = Deno.env.get('SUPABASE_URL')!;
const store = database(project, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

async function account(authorization: string) {
  const response = await fetch(project + '/auth/v1/user', {
    headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY')!, authorization },
  });
  if (response.status >= 500 || response.status === 429) throw new Error('Auth service unavailable');
  if (!response.ok) return null;
  const user = await response.json();
  return user.is_anonymous ? null : { id: user.id, appearance: user.user_metadata?.tablewild_wildling };
}

async function saveAppearance(authorization: string, appearance: Record<string, string>) {
  const response = await fetch(project + '/auth/v1/user', {
    method: 'PUT',
    headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY')!, authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { tablewild_wildling: appearance } }),
  });
  if (!response.ok) throw new Error('Wildling save failed');
}

const handle = handler(store, account, saveAppearance);
const revision = Deno.env.get('DENO_DEPLOYMENT_ID')?.match(/_(\d+)$/)?.[1];
Deno.serve(async (request) => {
  const response = await handle(request);
  if (revision) {
    response.headers.append('Access-Control-Expose-Headers', 'X-Tablewild-Backend-Revision');
    response.headers.set('X-Tablewild-Backend-Revision', 'v' + revision);
  }
  return response;
});
