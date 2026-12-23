#!/usr/bin/env node
// Small web UI for the preflight report. No dependencies, no build step.
//
//   node src/ui.mjs [--port 4022]     then open http://localhost:4022
//
// The page calls GET /api/preflight?url=...&account=G...&maxUsdc=0.05 on this
// server, which runs the exact same probe as the CLI (src/probe.mjs), so the
// browser never hits CORS and the verdicts cannot drift apart.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { probeEndpoint } from "./probe.mjs";

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>x402 Preflight — Stellar Agent Payment Doctor</title>
<style>
  body{font-family:system-ui,sans-serif;max-width:920px;margin:2rem auto;padding:0 1rem;color:#14181d}
  h1{font-size:1.4rem} .sub{color:#5a6472}
  label{display:block;margin:.8rem 0 .2rem;font-weight:600;font-size:.9rem}
  input{width:100%;padding:.55rem;border:1px solid #c4ccd6;border-radius:8px;font:inherit;box-sizing:border-box}
  .row{display:flex;gap:1rem}.row>div{flex:1}
  button{margin-top:1rem;padding:.6rem 1.4rem;border:0;border-radius:8px;background:#5b3df5;color:#fff;font:inherit;font-weight:700;cursor:pointer}
  .quick{margin-top:.6rem;font-size:.85rem}.quick a{color:#5b3df5;cursor:pointer;text-decoration:underline;margin-right:.8rem}
  #verdict{margin-top:1.4rem;padding:1rem;border-radius:10px;font-weight:800;font-size:1.2rem;display:none}
  .safe{background:#e3f6e8;color:#0c6b2d}.danger{background:#fde7e7;color:#9c1414}.neutral{background:#eef1f5;color:#33404f}
  table{width:100%;border-collapse:collapse;margin-top:1rem;font-size:.92rem}
  td{padding:.45rem .5rem;border-bottom:1px solid #e4e9ef;vertical-align:top}
  .pass{color:#0c6b2d;font-weight:700}.fail{color:#9c1414;font-weight:700}
  code{font-size:.82rem;word-break:break-all} pre{background:#0f141b;color:#d7e0ea;padding:1rem;border-radius:10px;overflow:auto;font-size:.78rem}
</style></head><body>
<h1>x402 Preflight</h1>
<p class="sub">Stellar Agent Payment Doctor — probe an x402 endpoint <b>before</b> your agent pays. Nothing is paid here.</p>
<label>Endpoint URL</label>
<input id="url" value="https://stellar.org/x402-demo/api/protected/testnet">
<div class="quick">Try the local demo seller (run <code>npm run seller</code> first):
  <a data-mode="good">good</a><a data-mode="wrong-asset">wrong-asset</a><a data-mode="over-cap">over-cap</a><a data-mode="no-sponsor">no-sponsor</a><a data-mode="bad-timeout">bad-timeout</a><a data-mode="bad-payto">bad-payto</a><a data-mode="wrong-network">wrong-network</a>
</div>
<div class="row">
  <div><label>Payer account (optional, G…)</label>
  <input id="account" value="GDPTI332OSWTLZILW4VZ6DQREHBQLDMKP6ESDRQJI4ILD7EQD7C6BUVL"></div>
  <div><label>Cap (USDC)</label><input id="maxUsdc" type="number" step="0.01" value="0.05"></div>
</div>
<button id="run">Run preflight</button>
<div id="verdict"></div>
<table id="checks"></table>
<details id="rawwrap" hidden><summary style="cursor:pointer;color:#5b3df5;font-weight:600;margin-top:1rem">Full JSON report</summary><pre id="raw"></pre></details>
<script>
const $=id=>document.getElementById(id);
document.querySelectorAll("[data-mode]").forEach(a=>a.onclick=()=>{
  $("url").value="http://localhost:4021/api/protected?mode="+a.dataset.mode; run();
});
async function run(){
  const v=$("verdict"); v.style.display="block"; v.className="neutral"; v.textContent="Probing…";
  $("checks").innerHTML=""; $("rawwrap").hidden=true;
  const q=new URLSearchParams({url:$("url").value,account:$("account").value,maxUsdc:$("maxUsdc").value});
  try{
    const r=await (await fetch("/api/preflight?"+q)).json();
    v.textContent=r.verdict+(r.detail?" — "+r.detail:"")+"  (HTTP "+r.httpStatus+")";
    v.className=r.verdict==="SAFE_TO_PAY"?"safe":r.verdict==="DO_NOT_PAY"?"danger":"neutral";
    $("checks").innerHTML=(r.checks||[]).map(c=>
      "<tr><td class="+(c.ok?"pass":"fail")+">"+(c.ok?"PASS":"FAIL")+"</td><td><b>"+c.id+"</b></td><td>"+c.detail+"</td></tr>").join("");
    $("rawwrap").hidden=false; $("raw").textContent=JSON.stringify(r,null,2);
  }catch(e){ v.className="danger"; v.textContent="Probe failed: "+e.message; }
}
$("run").onclick=run;
</script></body></html>`;

export function createUiServer() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(PAGE);
      return;
    }
    if (url.pathname === "/api/preflight") {
      const target = url.searchParams.get("url");
      if (!target || !/^https?:\/\//.test(target)) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "pass ?url=https://…" }));
        return;
      }
      try {
        const report = await probeEndpoint(target, {
          accountId: url.searchParams.get("account") || null,
          maxUsdc: Number(url.searchParams.get("maxUsdc")) || 0.05,
        });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(report, null, 2));
      } catch (e) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ verdict: "PROBE_FAILED", detail: e.message }));
      }
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const portArg = process.argv.indexOf("--port");
  const port = portArg >= 0 ? Number(process.argv[portArg + 1]) : 4022;
  createUiServer().listen(port, () => console.log(`x402 Preflight UI on http://localhost:${port}`));
}
