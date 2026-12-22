// Small client for the Supabase REST API, using the public key only.
// Access is limited by the row level security policies in the database.
const db = (() => {
  const TIMEOUT_MS = 15000;

  async function request(path, options = {}) {
    const { supabaseUrl, supabaseAnonKey } = window.APP_CONFIG || {};
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase isn’t configured. Create config.js from config.example.js.');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
        ...options,
        headers: { apikey: supabaseAnonKey, ...options.headers },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Supabase request failed (HTTP ${res.status}): ${await res.text()}`);
      return options.method === 'POST' ? null : await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    // return=minimal: the new row is not read back, so no SELECT policy is needed
    insert: (table, row) => request(table, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    }),
    select: (table, params) => request(`${table}?${new URLSearchParams(params)}`),
  };
})();
