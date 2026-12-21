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
  return user.is_anonymous ? null : user.id;
}

Deno.serve(handler(store, account));
