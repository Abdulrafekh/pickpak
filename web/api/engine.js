// PickPak engine on Vercel.
//
// Vercel can't run a C++ server directly, but a Vercel Function can start a
// program and talk to it. This function:
//   1. starts the engine (a Linux build of engine/src, in _engine/) the first
//      time it is called, listening only inside this function on 127.0.0.1;
//   2. forwards each request (/health, /route, /snap, /rider, ...) to it;
//   3. keeps it running while the function stays warm, so later requests
//      skip the start-up (loading the main-roads map takes about 0.1 s).
//
// The routes are mapped to this file by the "rewrites" in web/vercel.json.
// The engine keeps no bookings: those live in the app in the browser.
// So it doesn't matter which copy of the function answers a request.

const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const PORT = 18080;
const ENGINE_DIR = path.join(__dirname, "_engine");
const BIN = "/tmp/pickpak-engine";             // /tmp is the only writable folder
const ALLOWED = new Set(["health", "meta", "snap", "route", "rider", "lab/graph", "pseudocode"]);

let starting = null;                            // promise while the engine starts / is up

function ping() {
  return new Promise(resolve => {
    const r = http.get({ host: "127.0.0.1", port: PORT, path: "/health", timeout: 500 }, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    r.on("error", () => resolve(false));
    r.on("timeout", () => { r.destroy(); resolve(false); });
  });
}

function startEngine() {
  if (starting) return starting;
  starting = (async () => {
    if (await ping()) return;                   // still running from an earlier request
    // Git on Windows doesn't keep the "executable" flag, so copy and set it here.
    if (!fs.existsSync(BIN)) {
      fs.copyFileSync(path.join(ENGINE_DIR, "pickpak-engine"), BIN);
      fs.chmodSync(BIN, 0o755);
    }
    const child = spawn(BIN, [], {
      env: {
        DATA_DIR: path.join(ENGINE_DIR, "data"),
        DATASET: "pk-major",
        LAB_DATASET: "pk-cities",
        HOST: "127.0.0.1",
        PORT: String(PORT),
        CORS_ORIGIN: "*",
      },
      stdio: ["ignore", "inherit", "inherit"],  // engine output shows in Vercel's logs
    });
    child.on("exit", code => {
      console.log(`engine exited (${code})`);
      starting = null;
    });
    for (let i = 0; i < 100; i++) {             // wait up to ~10 s for it to listen
      if (await ping()) return;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error("engine did not start");
  })().catch(e => { starting = null; throw e; });
  return starting;
}

function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return Promise.resolve(null);
  if (req.body !== undefined && req.body !== null)        // Vercel already read it
    return Promise.resolve(Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body)));
  return new Promise((resolve, reject) => {
    const parts = [];
    req.on("data", c => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}

function forward(method, target, body) {
  return new Promise((resolve, reject) => {
    const r = http.request({
      host: "127.0.0.1", port: PORT, path: target, method,
      headers: body ? { "Content-Type": "application/json", "Content-Length": body.length } : {},
    }, res => {
      const parts = [];
      res.on("data", c => parts.push(c));
      res.on("end", () => resolve({ status: res.statusCode, type: res.headers["content-type"], body: Buffer.concat(parts) }));
    });
    r.on("error", reject);
    if (body) r.write(body);
    r.end();
  });
}

module.exports = async (req, res) => {
  // The rewrite sends /route as /api/engine?p=route (other query values are kept).
  const url = new URL(req.url, "http://x");
  const p = url.searchParams.get("p") || "health";
  url.searchParams.delete("p");
  if (!ALLOWED.has(p)) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ error: "not_found", message: `Unknown engine path /${p}` }));
  }
  const qs = url.searchParams.toString();
  const target = "/" + p + (qs ? "?" + qs : "");

  try {
    const body = await readBody(req);
    await startEngine();
    let out;
    try {
      out = await forward(req.method, target, body);
    } catch (e) {                                // engine went away: start it again once
      starting = null;
      await startEngine();
      out = await forward(req.method, target, body);
    }
    res.statusCode = out.status;
    res.setHeader("Content-Type", out.type || "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(out.body);
  } catch (e) {
    console.error(e);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "engine_unavailable", message: "The routing engine could not start. Try again in a moment." }));
  }
};
