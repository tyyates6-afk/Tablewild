// Only the server can read complete rooms, including hands and guest key digests.
export function database(project, serviceKey) {
  const endpoint = project + '/rest/v1/';
  async function request(filter, method = 'GET', body, table = 'tablewild_tabletop_rooms') {
    const response = await fetch(endpoint + table + '?' + filter, {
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
    async friend(sender, friendshipId) {
      const [link] = await request(new URLSearchParams({
        id: 'eq.' + friendshipId, accepted: 'eq.true', select: 'user_low,user_high',
        or: `(user_low.eq.${sender},user_high.eq.${sender})`,
      }), 'GET', undefined, 'tablewild_friendships');
      if (!link) return null;
      const [profile] = await request(new URLSearchParams({
        user_id: 'eq.' + sender, select: 'handle',
      }), 'GET', undefined, 'tablewild_profiles');
      if (!profile) return null;
      return { recipient: link.user_low === sender ? link.user_high : link.user_low, inviter: profile.handle };
    },
    async invitations(recipient) {
      return request(new URLSearchParams({
        select: 'code,game:state->>game,invites:state->friendInvites',
        state: 'cs.' + JSON.stringify({ friendInvites: [{ recipient }] }),
        expires_at: 'gt.now', order: 'expires_at.desc,code.asc', limit: '100',
      }));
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
