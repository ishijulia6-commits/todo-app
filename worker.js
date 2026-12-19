// Cloudflare Worker: やることアプリ ⇄ Notion の中継
// 必要な設定（Settings → Variables and Secrets）:
//   NOTION_TOKEN … Notionインテグレーションのシークレット（secret_… / ntn_…）
//   APP_KEY      … アプリに入れる合言葉（自分で決めた長めの文字列）
const DB_ID = "43a41b122c7981ebaf60e70745e5258b";
const NV = "2022-06-28";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,X-Key",
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const plain = (p) => (p?.rich_text || p?.title || []).map((t) => t.plain_text).join("");

async function notion(env, path, body, method = "POST") {
  const r = await fetch("https://api.notion.com/v1/" + path, {
    method,
    headers: { Authorization: "Bearer " + env.NOTION_TOKEN, "Notion-Version": NV, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.message || "notion " + r.status);
  return d;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (!env.APP_KEY || req.headers.get("X-Key") !== env.APP_KEY) return json({ error: "bad key" }, 401);
    const url = new URL(req.url);
    try {
      if (url.pathname === "/query") {
        let results = [], cursor;
        for (let i = 0; i < 10; i++) {
          const d = await notion(env, `databases/${DB_ID}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
          for (const p of d.results) {
            const P = p.properties;
            results.push({
              url: p.url,
              Name: plain(P.Name),
              "date:Date:start": P.Date?.date?.start || "",
              Subject: P.Subject?.select?.name || "",
              Material: P.Material?.select?.name || "",
              Done: P.Done?.checkbox ? "__YES__" : "__NO__",
              Problems: plain(P.Problems),
              Checked: plain(P.Checked),
            });
          }
          if (!d.has_more) break;
          cursor = d.next_cursor;
        }
        return json({ results, has_more: false });
      }
      if (url.pathname === "/update" && req.method === "POST") {
        const { page_id, done, checked, problems } = await req.json();
        if (!/^[0-9a-f]{32}$/i.test(page_id || "")) return json({ error: "bad id" }, 400);
        const t = (s) => [{ type: "text", text: { content: String(s || "").slice(0, 1900) } }];
        await notion(env, "pages/" + page_id, { properties: { Done: { checkbox: !!done }, Checked: { rich_text: t(checked) }, Problems: { rich_text: t(problems) } } }, "PATCH");
        return json({ ok: true });
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },
};
