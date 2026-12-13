import http from "http";
import fs from "fs";
import path from "path";
import QRCode from "qrcode";
import { startBot, sendInteractiveCard, getLatestQr } from "./index.js";
import { extractDailyLeads } from "./extractLeads.js";
const PORT = process.env.PORT || 4020;
const LEADS_FILE = path.resolve("./leads.json");
const SENT_LOG_FILE = path.resolve("./data_arif/sent_batches.json");
const PHOTO_PATH = path.resolve("./photo.jpg");
const SCHEDULE_HOURS_IST = [9, 13, 17, 21]; // 9:00 AM, 1:00 PM, 5:00 PM, 9:00 PM IST
const PER_CATEGORY_PER_SLOT = 3; // 3 kirana + 3 job + 3 student = 9 per slot
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function randomDelayMs(minSec = 10, maxSec = 18) {
  return (minSec + Math.floor(Math.random() * (maxSec - minSec + 1))) * 1000;
}
function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}
function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}
function getIstTimeParts() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    dateKey: `${map.year}-${map.month}-${map.day}-${map.hour}`,
    hour: Number(map.hour),
    minute: Number(map.minute),
    formatted: `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute} IST`,
  };
}
function pickSlotBatch(allLeads) {
  const buckets = {
    kirana: allLeads.filter((x) => x.category === "kirana"),
    job: allLeads.filter((x) => x.category === "job"),
    student: allLeads.filter((x) => x.category === "student"),
  };
  const selected = [];
  for (const cat of ["kirana", "job", "student"]) {
    selected.push(...buckets[cat].slice(0, PER_CATEGORY_PER_SLOT));
  }
  return selected;
}
let batchRunning = false;
let botReady = false;
export async function runSlotBatch(sock, slotLabel = "MANUAL") {
  if (batchRunning) return;
  batchRunning = true;
  try {
    extractDailyLeads();
    const currentLeads = readJson(LEADS_FILE, []);
    const selected = pickSlotBatch(currentLeads);
    if (selected.length === 0) {
      console.log(`[${slotLabel}] Koi available lead nahi mili.`);
      return;
    }
    console.log(`[${slotLabel}] Sending ${selected.length} messages...`);
    const photo = fs.existsSync(PHOTO_PATH) ? PHOTO_PATH : null;
    const sentPhones = new Set();
    for (let i = 0; i < selected.length; i++) {
      const lead = selected[i];
      try {
        const ok = await sendInteractiveCard(sock, lead, photo);
        if (ok) sentPhones.add(lead.phone);
      } catch (err) {
        console.error(`[ERROR] Failed for ${lead.phone}:`, err?.message || err);
      }
      if (i < selected.length - 1) {
        const isMiniSlotBoundary = (i + 1) % 5 === 0;
        const waitMs = isMiniSlotBoundary ? randomDelayMs(45, 70) : randomDelayMs(10, 18);
        await sleep(waitMs);
      }
    }
    const remaining = readJson(LEADS_FILE, []).filter((x) => !sentPhones.has(x.phone));
    writeJson(LEADS_FILE, remaining);
    const logs = readJson(SENT_LOG_FILE, []);
    logs.push({
      slotLabel,
      sentCount: sentPhones.size,
      phones: Array.from(sentPhones),
      at: new Date().toISOString(),
    });
    writeJson(SENT_LOG_FILE, logs);
    console.log(`[${slotLabel}] Sent: ${sentPhones.size}. Remaining: ${remaining.length}`);
  } finally {
    batchRunning = false;
  }
}
function startHealthServer() {
  http
    .createServer(async (req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      if (cleanUrl === "/health" || cleanUrl === "/ping") {
        const ist = getIstTimeParts();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.writeHead(200);
        return res.end(
          JSON.stringify({
            ok: true,
            service: "arif-wa-worker",
            owner: "Arif Piparani",
            botReady,
            istTime: ist.formatted,
          })
        );
      }
      if (cleanUrl === "/qr") {
        const qr = typeof getLatestQr === "function" ? getLatestQr() : null;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.writeHead(200);
        if (botReady) {
          return res.end(
            `<!doctype html><html><body style="font-family:sans-serif;text-align:center;padding:40px;">
              <h2>WhatsApp Connected: Arif Piparani (919316409290)</h2>
              <p>Bot ready hai. Ab QR scan karne ki zaroorat nahi hai.</p>
            </body></html>`
          );
        }
        if (!qr) {
          return res.end(
            `<!doctype html><html><head><meta http-equiv="refresh" content="4"></head>
            <body style="font-family:sans-serif;text-align:center;padding:40px;">
              <h2>QR generate ho raha hai...</h2>
              <p>Page har 4 second mein automatically refresh hoga.</p>
            </body></html>`
          );
        }
        const dataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        return res.end(
          `<!doctype html><html><head><meta http-equiv="refresh" content="15"></head>
          <body style="font-family:sans-serif;text-align:center;padding:30px;">
            <h2>Arif Piparani (919316409290) - Scan QR</h2>
            <img src="${dataUrl}" alt="WhatsApp QR Code" style="border:8px solid #111;border-radius:12px;" />
            <p>WhatsApp -> Linked Devices -> Link a Device se scan karein.</p>
          </body></html>`
        );
      }
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.writeHead(404);
      res.end(JSON.stringify({ ok: false }));
    })
    .listen(PORT, () => {
      console.log(`🟢 Arif WA Worker HTTP server on port ${PORT}`);
    });
}
function startClockWatcher(sock) {
  let lastTriggeredKey = "";
  setInterval(async () => {
    const ist = getIstTimeParts();
    if (
      SCHEDULE_HOURS_IST.includes(ist.hour) &&
      ist.minute === 0 &&
      lastTriggeredKey !== ist.dateKey
    ) {
      lastTriggeredKey = ist.dateKey;
      await runSlotBatch(sock, `IST_SLOT_${String(ist.hour).padStart(2, "0")}:00`);
    }
  }, 20 * 1000);
  console.log("🕒 IST 4-Slot Scheduler active (09:00, 13:00, 17:00, 21:00 IST).");
}
async function main() {
  startHealthServer();
  const runNow = process.argv.includes("--now");
  let didInitialRun = false;
  await startBot(async (sock) => {
    botReady = true;
    startClockWatcher(sock);
    if (runNow && !didInitialRun) {
      didInitialRun = true;
      await runSlotBatch(sock, "IMMEDIATE_TEST");
    }
  });
}
main();
