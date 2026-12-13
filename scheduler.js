import fs from "fs";
import path from "path";
import { startBot, sendInteractiveCard } from "./index.js";
import { extractDailyLeads } from "./extractLeads.js";
const LEADS_FILE = path.resolve("./leads.json");
const SENT_LOG_FILE = path.resolve("./data_arif/sent_batches.json");
const PHOTO_PATH = path.resolve("./photo.jpg");
const SCHEDULE_HOURS = [9, 13, 17, 21];
const PER_CATEGORY_PER_SLOT = 3;
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function randomDelayMs(minSec = 10, maxSec = 18) {
  const sec = minSec + Math.floor(Math.random() * (maxSec - minSec + 1));
  return sec * 1000;
}
function readLeads() {
  try {
    const raw = fs.readFileSync(LEADS_FILE, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}
function saveLeads(list) {
  fs.writeFileSync(LEADS_FILE, JSON.stringify(list, null, 2), "utf8");
}
function appendSentLog(entry) {
  let logs = [];
  try {
    if (fs.existsSync(SENT_LOG_FILE)) {
      const raw = fs.readFileSync(SENT_LOG_FILE, "utf8").replace(/^\uFEFF/, "");
      logs = JSON.parse(raw);
    }
  } catch {
    logs = [];
  }
  logs.push(entry);
  fs.writeFileSync(SENT_LOG_FILE, JSON.stringify(logs, null, 2), "utf8");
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
export async function runSlotBatch(sock, slotLabel = "MANUAL") {
  if (batchRunning) return;
  batchRunning = true;
  try {
    extractDailyLeads();
    const currentLeads = readLeads();
    const selected = pickSlotBatch(currentLeads);
    if (selected.length === 0) {
      console.log(`[${slotLabel}] Koi available lead nahi mili.`);
      return;
    }
    console.log(`[${slotLabel}] Sending ${selected.length} messages...`);
    const photo = fs.existsSync(PHOTO_PATH) ? PHOTO_PATH : null;
    const actuallySentPhones = new Set();
    for (let i = 0; i < selected.length; i++) {
      const lead = selected[i];
      try {
        const ok = await sendInteractiveCard(sock, lead, photo);
        if (ok) actuallySentPhones.add(lead.phone);
      } catch (err) {
        console.error(`[ERROR] Failed for ${lead.phone}:`, err?.message || err);
      }
      if (i < selected.length - 1) {
        const isMiniSlotBoundary = (i + 1) % 5 === 0;
        const waitMs = isMiniSlotBoundary ? randomDelayMs(45, 70) : randomDelayMs(10, 18);
        await sleep(waitMs);
      }
    }
    const remaining = readLeads().filter((x) => !actuallySentPhones.has(x.phone));
    saveLeads(remaining);
    appendSentLog({
      slotLabel,
      sentCount: actuallySentPhones.size,
      phones: Array.from(actuallySentPhones),
      at: new Date().toISOString(),
    });
    console.log(`[${slotLabel}] Sent: ${actuallySentPhones.size}. Remaining leads: ${remaining.length}`);
  } finally {
    batchRunning = false;
  }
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
      const label = `SLOT_${String(hour).padStart(2, "0")}:00`;
      await runSlotBatch(sock, label);
    }
  }, 30 * 1000);
  console.log("🕒 Scheduler active for 09:00, 13:00, 17:00, 21:00 (9 leads/slot: 3 kirana, 3 job, 3 student).");
}
async function main() {
  const runNow = process.argv.includes("--now");
  let didInitialRun = false;
  await startBot(async (sock) => {
    startClockWatcher(sock);
    if (runNow && !didInitialRun) {
      didInitialRun = true;
      await runSlotBatch(sock, "IMMEDIATE_TEST");
    }
  });
}
main();
