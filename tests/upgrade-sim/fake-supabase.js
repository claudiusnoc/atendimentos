/* Dublê do supabase-js para a simulação: o "banco" vive na página do teste (parent.__sim). */
(() => {
  const sim = window.parent.__sim;
  const client = window.name;
  const run = query => new Promise(resolve => setTimeout(() => resolve(JSON.parse(sim.exec(client, JSON.stringify(query)))), 5));
  function from(table) {
    const query = { table, op: 'select', filters: [], order: [], range: null, limit: null, single: null, values: null, options: null };
    const builder = {
      select() { return builder; },
      insert(values) { query.op = 'insert'; query.values = values; return builder; },
      update(values) { query.op = 'update'; query.values = values; return builder; },
      upsert(values, options) { query.op = 'upsert'; query.values = values; query.options = options; return builder; },
      delete() { query.op = 'delete'; return builder; },
      eq(column, value) { query.filters.push(['eq', column, value]); return builder; },
      in(column, values) { query.filters.push(['in', column, values]); return builder; },
      ilike(column, pattern) { query.filters.push(['ilike', column, pattern]); return builder; },
      order(column) { query.order.push(column); return builder; },
      range(start, end) { query.range = [start, end]; return builder; },
      limit(count) { query.limit = count; return builder; },
      maybeSingle() { query.single = 'maybe'; return builder; },
      single() { query.single = 'one'; return builder; },
      then(onFulfilled, onRejected) { return run(query).then(onFulfilled, onRejected); },
    };
    return builder;
  }
  const session = { user: { id: 'user-1' } };
  window.supabase = {
    createClient: () => ({
      from,
      channel(name) {
        const channel = {
          name, handlers: [],
          on(_type, filter, callback) { channel.handlers.push({ filter, callback }); return channel; },
          subscribe() { sim.subscribe(client, channel); return channel; },
        };
        return channel;
      },
      removeChannel(channel) { sim.unsubscribe(client, channel); },
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
        onAuthStateChange(callback) { setTimeout(() => callback('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
        signInWithPassword: async () => ({ data: { user: session.user, session }, error: null }),
        signOut: async () => ({ error: null }),
        updateUser: async () => ({ error: null }),
      },
    }),
  };
})();
