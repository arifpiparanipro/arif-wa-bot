import http from "http";
import fs from "fs";
import path from "path";
import { extractDailyLeads } from "./extractLeads.js";
const PORT = process.env.PORT || 4010;
const LEADS_FILE = path.resolve("./leads.json");
const UNSUB_FILE = path.resolve("./data_arif/unsubscribed.json");
const CHAT_FILE = path.resolve("./data_arif/chat_state.json");
const SENT_FILE = path.resolve("./data_arif/sent_batches.json");
function readSafe(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}
const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.url === "/health") {
    res.writeHead(200);
    return res.end(JSON.stringify({ ok: true, service: "arif-lead-engine", owner: "Arif Piparani" }));
  }
  if (req.url === "/extract" && req.method === "POST") {
    const list = extractDailyLeads();
    res.writeHead(200);
    return res.end(JSON.stringify({ ok: true, extracted: list.length }));
  }
  if (req.url === "/stats") {
    const leads = readSafe(LEADS_FILE, []);
    const unsub = readSafe(UNSUB_FILE, []);
    const chats = readSafe(CHAT_FILE, {});
    const batches = readSafe(SENT_FILE, []);
    res.writeHead(200);
    return res.end(
      JSON.stringify({
        owner: "Arif Piparani",
        senderNumber: "919316409290",
        queuedLeads: leads.length,
        unsubscribedCount: unsub.length,
        activeChats: Object.keys(chats).length,
        totalBatchesSent: batches.length,
      })
    );
  }
  res.writeHead(404);
  res.end(JSON.stringify({ ok: false, error: "Not found" }));
});
server.listen(PORT, () => {
  console.log(`🚀 Arif Lead Engine running on port ${PORT}`);
  extractDailyLeads();
});
