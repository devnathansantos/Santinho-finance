// API de sincronização do Santinho Finance (Cloudflare Worker + D1). Guarda só dados cifrados.
const ORIGIN = "https://devnathansantos.github.io";
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const sha = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: {
  "Content-Type": "application/json", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "Content-Type,Authorization,X-User",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS" } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return out({});
    try {
      const path = new URL(req.url).pathname;
      const user = decodeURIComponent(req.headers.get("X-User") || "").trim().toLowerCase();
      const key = (req.headers.get("Authorization") || "").replace("Bearer ", "");
      if (!/^.{3,60}$/.test(user) || !/^[0-9a-f]{64}$/.test(key)) return out({ error: "Dados inválidos." }, 400);
      const row = await env.DB.prepare("SELECT * FROM accounts WHERE user=?").bind(user).first();

      if (path === "/register" && req.method === "POST") {
        const { invite } = await req.json().catch(() => ({}));
        if (!env.INVITE || String(invite || "").trim() !== env.INVITE) return out({ error: "Código de convite inválido." }, 403);
        if (row) return out({ error: "Esse usuário já existe." }, 409);
        const { n } = await env.DB.prepare("SELECT COUNT(*) n FROM accounts").first();
        if (n >= 20) return out({ error: "Limite de contas atingido." }, 403);
        const salt = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO accounts(user,salt,hash) VALUES(?,?,?)").bind(user, salt, await sha(salt + key)).run();
        return out({ version: 0 });
      }

      const now = Date.now();
      if (row && row.locked_until > now) return out({ error: "Muitas tentativas. Espere 15 minutos." }, 429);
      if (!row || await sha(row.salt + key) !== row.hash) {
        if (row) await env.DB.prepare("UPDATE accounts SET fails=CASE WHEN fails>=9 THEN 0 ELSE fails+1 END, locked_until=CASE WHEN fails>=9 THEN ? ELSE 0 END WHERE user=?").bind(now + 900000, user).run();
        return out({ error: "Usuário ou senha da nuvem inválidos." }, 401);
      }
      if (row.fails) await env.DB.prepare("UPDATE accounts SET fails=0 WHERE user=?").bind(user).run();

      if (path === "/data" && req.method === "GET") return out({ data: row.data, version: row.version });
      if (path === "/data" && req.method === "PUT") {
        const { data, version } = await req.json();
        if (typeof data !== "string" || data.length > 1500000) return out({ error: "Dados grandes demais." }, 413);
        const r = await env.DB.prepare("UPDATE accounts SET data=?, version=version+1 WHERE user=? AND version=?").bind(data, user, version).run();
        return r.meta.changes ? out({ version: version + 1 }) : out({ error: "A nuvem tem dados mais novos." }, 409);
      }
      if (path === "/account" && req.method === "DELETE") {
        await env.DB.prepare("DELETE FROM accounts WHERE user=?").bind(user).run();
        return out({ ok: true });
      }
      return out({ error: "Não encontrado." }, 404);
    } catch {
      return out({ error: "Erro no servidor." }, 500);
    }
  }
};
