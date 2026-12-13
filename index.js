import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import P from "pino";
import qrcode from "qrcode-terminal";
import fs from "fs";
import path from "path";
const SENDER_NAME = "Arif Piparani";
const SENDER_NUMBER = "919316409290";
const CALENDLY_LINK = "https://calendly.com/your-arif-link";
const AUTH_DIR = path.resolve("./auth_arif_9316409290");
const DATA_DIR = path.resolve("./data_arif");
const UNSUB_FILE = path.join(DATA_DIR, "unsubscribed.json");
const CHAT_STATE_FILE = path.join(DATA_DIR, "chat_state.json");
fs.mkdirSync(DATA_DIR, { recursive: true });
function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(fallback, null, 2), "utf8");
      return fallback;
    }
    const rawText = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(rawText);
  } catch {
    return fallback;
  }
}
function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}
const unsubList = new Set(readJson(UNSUB_FILE, []));
const chatState = readJson(CHAT_STATE_FILE, {});
function normalizePhone(val) {
  let digits = String(val || "")
    .replace(/@s\.whatsapp\.net|@lid|@c\.us/g, "")
    .replace(/\D/g, "");
  if (digits.length === 10) digits = "91" + digits;
  return digits;
}
function markUnsub(phoneOrJid) {
  const clean = normalizePhone(phoneOrJid);
  unsubList.add(clean);
  writeJson(UNSUB_FILE, Array.from(unsubList));
}
function buildMessage(lead) {
  const name = lead.name || "dost";
  if (lead.category === "kirana") {
    return (
      `Hi ${name}, aajkal kirana ki dukaan chalana pehle jaisa aasaan nahi raha - har gali-nukkad par badhta competition, customers ko zyada discount dene ka pressure, aur uske upar kam hota margin. Roz 8 se 10 ghante counter par baithkar bhi jab mehnat ke hisaab se munafa na mile aur thakan alag ho, to ek extra income ka sahara zaroori lagta hai. Main ${SENDER_NAME} hoon, aur main kirana store owners ko ek aisa practical aur flexible side-income system batata hoon jo aapki maujooda kirana dukaan ko disturb kiye bina saath chal sake.\n\n` +
      `Kya aap 2 minute ki baat ke liye open hain?\n` +
      `Reply YES for details or NO to unsubscribe.`
    );
  }
  if (lead.category === "job") {
    return (
      `Hi ${name}, jo log roz ek hi job ka routine, aane-jaane ka stress, aur mahine ke aakhir mein salary ka wahi hisaab-kitaab sambhalte hain, unke liye andar se thakan aana aam baat hai. Jab mehnat poori ho rahi ho lekin savings aur aage badhne ki speed utni na mile, to ek extra income stream ka hona kaafi bharosa deta hai. Main ${SENDER_NAME} hoon, aur main job karne walon ko unke job hours ke baad ek structured side-income aur growth model samjhaata hoon.\n\n` +
      `Kya aap is par ek chhota sa overview dekhna chahenge?\n` +
      `Reply YES for details or NO to unsubscribe.`
    );
  }
  return (
    `Hi ${name}, college, lectures, assignments aur aane wale career ke pressure ke beech har student chahta hai ki woh apni pocket money aur zarooraton ke liye kisi par poori tarah depend na rahe. Energy aur seekhne ki lagan sabmein hoti hai, bas ek aisa system chahiye jo padhai ko disturb kiye bina kaam kare. Main ${SENDER_NAME} hoon, aur main students ko practical skills aur side-income banane ka ek simple, step-by-step tareeka share karta hoon.\n\n` +
    `Agar aap padhai ke saath apni ek alag income shuru karne mein interested hain, to kya main aapko details bhej sakoon?\n` +
    `Reply YES for details or NO to unsubscribe.`
  );
}
export async function sendInteractiveCard(sock, lead, photoPath = null) {
  const cleanPhone = normalizePhone(lead.phone);
  if (!cleanPhone || cleanPhone.length < 11) {
    console.log(`[INVALID PHONE] ${lead.phone}`);
    return false;
  }
  if (unsubList.has(cleanPhone)) {
    console.log(`[SKIP UNSUB] ${cleanPhone}`);
    return false;
  }
  const lookupJid = `${cleanPhone}@s.whatsapp.net`;
  let targetJid = lookupJid;
  try {
    const results = await sock.onWhatsApp(lookupJid);
    const match = Array.isArray(results) ? results.find((r) => r.exists) : null;
    if (!match || !match.jid) {
      console.log(`[NOT_ON_WA] ${cleanPhone}`);
      return false;
    }
    targetJid = match.jid;
  } catch (err) {
    console.log(`[LOOKUP_WARN] ${cleanPhone}: ${err?.message || err}`);
  }
  const body = buildMessage(lead);
  const payload =
    photoPath && fs.existsSync(photoPath)
      ? { image: fs.readFileSync(photoPath), caption: body }
      : { text: body };
  await sock.sendMessage(targetJid, payload);
  chatState[cleanPhone] = {
    name: lead.name || "",
    category: lead.category || "",
    jid: targetJid,
    stage: "AWAITING_YES_NO",
    updatedAt: new Date().toISOString(),
  };
  writeJson(CHAT_STATE_FILE, chatState);
  console.log(`[SENT] ${cleanPhone} (${lead.category}) -> ${targetJid}`);
  return true;
}
function parseReply(msg) {
  const m = msg.message;
  if (!m) return { type: null, rawText: "" };
  const rawText = (m.conversation || m.extendedTextMessage?.text || "").trim();
  const lower = rawText.toLowerCase();
  if (["yes", "y", "haan", "han", "ok", "1"].includes(lower)) {
    return { type: "YES", rawText };
  }
  if (["no", "n", "nahi", "stop", "unsubscribe", "2"].includes(lower)) {
    return { type: "NO", rawText };
  }
  if (lower.length > 0) {
    return { type: "CHAT", rawText };
  }
  return { type: null, rawText: "" };
}
async function handleAutoChatReply(sock, jid, cleanPhone, text) {
  const lower = text.toLowerCase();
  const st = chatState[cleanPhone] || {};
  let replyText = "";
  if (lower.includes("time") || lower.includes("ghanta") || lower.includes("kitna")) {
    replyText =
      `Aap apne free time mein daily thoda waqt nikaal kar is system ko samajh aur chala sakte hain. Poori clear detail ke liye yahan slot book kar lijiye:\n${CALENDLY_LINK}`;
  } else if (lower.includes("kaam") || lower.includes("kya") || lower.includes("detail") || lower.includes("process")) {
    replyText =
      `Main ${SENDER_NAME} hoon. Main ek practical aur structured side-income model share karta hoon jisme step-by-step guidance milti hai. Aap yahan apna 2-minute ka slot book kar sakte hain:\n${CALENDLY_LINK}`;
  } else if (st.stage === "CALENDLY_SENT") {
    replyText =
      `Ji bilkul! Agar aapne slot book kar liya hai to bahut achha, warna yahan se direct booking kar sakte hain:\n${CALENDLY_LINK}\n\nAgar abhi aage message nahi chahiye to NO ya UNSUBSCRIBE likh dein.`;
  } else {
    replyText =
      `Dhanyavaad ${st.name || "ji"}! Main ${SENDER_NAME} hoon. Agar aap detail samajhna chahte hain to YES likhein ya yahan slot book karein:\n${CALENDLY_LINK}\n\nOpt-out ke liye NO likhein.`;
  }
  await sock.sendMessage(jid, { text: replyText });
  chatState[cleanPhone] = {
    ...st,
    lastUserMessage: text,
    updatedAt: new Date().toISOString(),
  };
  writeJson(CHAT_STATE_FILE, chatState);
}
let activeSock = null;
let reconnectTimer = null;
export async function startBot(onReady = null) {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (activeSock?.ws) {
    try {
      activeSock.ws.close();
    } catch {}
    activeSock = null;
  }
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version,
    auth: state,
    logger: P({ level: "silent" }),
    browser: ["Arif-9316409290", "Windows", "1.0.0"],
    printQRInTerminal: false,
  });
  activeSock = sock;
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log(`\nWhatsApp number ${SENDER_NUMBER} (${SENDER_NAME}) se QR scan karein:\n`);
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      console.log(`✅ Connected: ${SENDER_NAME} (${SENDER_NUMBER})`);
      if (typeof onReady === "function") onReady(sock);
    }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const retry = code !== DisconnectReason.loggedOut;
      console.log(`⚠️ Disconnected (${code}). Retry: ${retry}`);
      if (retry && code !== 440) {
        reconnectTimer = setTimeout(() => startBot(onReady), 5000);
      }
    }
  });
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      const jid = msg.key.remoteJid;
      if (!jid || jid.endsWith("@g.us") || jid === "status@broadcast") continue;
      const cleanPhone = normalizePhone(jid);
      const parsed = parseReply(msg);
      if (parsed.type === "YES") {
        await sock.sendMessage(jid, {
          text:
            `Bahut badhiya! Main ${SENDER_NAME} bol raha hoon.\n\n` +
            `Apni suvidha ke hisaab se yahan apna slot book kar lijiye:\n` +
            `${CALENDLY_LINK}`,
        });
        chatState[cleanPhone] = {
          ...(chatState[cleanPhone] || {}),
          stage: "CALENDLY_SENT",
          updatedAt: new Date().toISOString(),
        };
        writeJson(CHAT_STATE_FILE, chatState);
        console.log(`[YES -> CALENDLY] ${cleanPhone}`);
      } else if (parsed.type === "NO") {
        markUnsub(cleanPhone);
        await sock.sendMessage(jid, {
          text: "You have been successfully listed in unsubscribe.",
        });
        chatState[cleanPhone] = {
          ...(chatState[cleanPhone] || {}),
          stage: "UNSUBSCRIBED",
          updatedAt: new Date().toISOString(),
        };
        writeJson(CHAT_STATE_FILE, chatState);
        console.log(`[NO -> UNSUBSCRIBED] ${cleanPhone}`);
      } else if (parsed.type === "CHAT") {
        await handleAutoChatReply(sock, jid, cleanPhone, parsed.rawText);
        console.log(`[AUTO-CHAT] ${cleanPhone}: ${parsed.rawText}`);
      }
    }
  });
  return sock;
}
if (process.argv[1] && process.argv[1].endsWith("index.js")) {
  startBot();
}
