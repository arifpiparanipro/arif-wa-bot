import fs from "fs";
import path from "path";
const RAW_LEADS_FILE = path.resolve("./raw_leads.json");
const LEADS_FILE = path.resolve("./leads.json");
const UNSUB_FILE = path.resolve("./data_arif/unsubscribed.json");
const STATE_FILE = path.resolve("./data_arif/chat_state.json");
function loadJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    const content = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(content);
  } catch {
    return fallback;
  }
}
function normPhone(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return d;
}
export function extractDailyLeads() {
  const unsub = new Set(loadJson(UNSUB_FILE, []).map(normPhone));
  const state = loadJson(STATE_FILE, {});
  const raw = loadJson(RAW_LEADS_FILE, null);
  const sourceList = Array.isArray(raw) ? raw : loadJson(LEADS_FILE, []);
  const seen = new Set();
  const cleanLeads = [];
  for (const item of sourceList) {
    const phone = normPhone(item.phone);
    const category = String(item.category || "").toLowerCase().trim();
    if (!phone || phone.length < 10) continue;
    if (!["kirana", "job", "student"].includes(category)) continue;
    if (unsub.has(phone)) continue;
    if (seen.has(phone)) continue;
    if (state[phone]?.status === "SENT" || state[phone]?.stage === "CALENDLY_SENT") continue;
    seen.add(phone);
    cleanLeads.push({
      name: String(item.name || "dost").trim(),
      phone,
      category,
    });
  }
  fs.writeFileSync(LEADS_FILE, JSON.stringify(cleanLeads, null, 2), "utf8");
  console.log(`[EXTRACT] Ready leads count: ${cleanLeads.length}`);
  return cleanLeads;
}
if (process.argv[1] && process.argv[1].endsWith("extractLeads.js")) {
  extractDailyLeads();
}
