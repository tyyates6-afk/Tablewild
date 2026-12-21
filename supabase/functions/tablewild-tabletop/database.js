// Only the server can read complete rooms, including hands and guest key digests.
export function database(project, serviceKey) {
  const endpoint = project + '/rest/v1/tablewild_tabletop_rooms?';
  async function request(filter, method = 'GET', body) {
    const response = await fetch(endpoint + filter, {
      method, headers: {
        apikey: serviceKey, Authorization: 'Bearer ' + serviceKey,
        'Content-Type': 'application/json', Prefer: 'return=representation',
      },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error('Database request failed');
    return response.json();
  }
  return {
    async create(code, state) {
      await request('expires_at=lt.now&select=code', 'DELETE');
      await request('select=code', 'POST', { code, state });
    },
    async read(code) {
      const [row] = await request('select=revision,state&code=eq.' + code + '&expires_at=gt.now');
      return row;
    },
    async commit(code, revision, state) {
      const filter = 'select=code&code=eq.' + code + '&revision=eq.' + revision;
      const rows = state.players.length
        ? await request(filter, 'PATCH', { revision: revision + 1, state,
          expires_at: new Date(Date.now() + 86400000).toISOString() })
        : await request(filter, 'DELETE');
      return rows.length === 1;
    },
  };
}
