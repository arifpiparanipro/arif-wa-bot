import http from "http";
import fs from "fs";
import path from "path";
import { startBot, sendInteractiveCard } from "./index.js";
import { extractDailyLeads } from "./extractLeads.js";
const PORT = process.env.PORT || 4020;
const LEADS_FILE = path.resolve("./leads.json");
const SENT_LOG_FILE = path.resolve("./data_arif/sent_batches.json");
const PHOTO_PATH = path.resolve("./photo.jpg");
const SCHEDULE_HOURS = [9, 13, 17, 21]; // 9:00 AM, 1:00 PM, 5:00 PM, 9:00 PM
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
    .createServer((req, res) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      if (req.url === "/health") {
        res.writeHead(200);
        return res.end(JSON.stringify({ ok: true, service: "arif-wa-worker", botReady }));
      }
      res.writeHead(404);
      res.end(JSON.stringify({ ok: false }));
    })
    .listen(PORT, () => {
      console.log(`🟢 Arif WA Worker health server on port ${PORT}`);
    });
}
function startClockWatcher(sock) {
  let lastTriggeredKey = "";
  setInterval(async () => {
    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();
    const dayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}-${hour}`;
    if (SCHEDULE_HOURS.includes(hour) && minute === 0 && lastTriggeredKey !== dayKey) {
      lastTriggeredKey = dayKey;
      await runSlotBatch(sock, `SLOT_${String(hour).padStart(2, "0")}:00`);
    }
  }, 30 * 1000);
  console.log("🕒 4-Slot Scheduler active (9:00 AM, 1:00 PM, 5:00 PM, 9:00 PM).");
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
