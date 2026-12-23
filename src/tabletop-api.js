import { accountApi } from './account-api.js';
import { recordBackendRevision } from './version.js';

const endpoint = 'https://ulmohuyglnwvyrwktqfz.supabase.co/functions/v1/tablewild-tabletop';
const local = globalThis.location?.hostname === '127.0.0.1'
  && new URLSearchParams(location.search).get('localTabletop') === '1';
let guestKey;

function seatKey() {
  if (guestKey) return guestKey;
  try { guestKey = sessionStorage.getItem('tablewild-tabletop-seat'); } catch {}
  if (!guestKey) {
    guestKey = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem('tablewild-tabletop-seat', guestKey); } catch {}
  }
  return guestKey;
}

export async function send(action) {
  const token = local ? null : await accountApi.accessToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  else headers['X-Tablewild-Key'] = seatKey();
  const response = await fetch(local ? '/local-tabletop' : endpoint, {
    method: 'POST', headers, body: JSON.stringify(action),
    cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000),
    keepalive: action.type === 'call-update' && action.kind === 'leave',
  });
  recordBackendRevision('Tabletop', response);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Tabletop service unavailable.'), { status: response.status });
  return data;
}
