import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason
} from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
const logger = pino({ level: "silent" });
let reconnectTimer;

function getText(message) {
  const m = message?.message;
  return (m?.conversation || m?.extendedTextMessage?.text || "").trim();
}

async function connect() {
  if (!/^\d{8,15}$/.test(config.phoneNumber)) {
    console.error("Isi config.json phoneNumber dengan format internasional, contoh 62812xxxxxxx.");
    process.exit(1);
  }

  const { state, saveCreds } = await useMultiFileAuthState(path.join(root, "session"));
  const sock = makeWASocket({
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: ["balisy", "Chrome", "1.0.0"],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async ({ connection, lastDisconnect }) => {
    if (connection === "connecting") console.log("[CONNECT] Menghubungkan WhatsApp...");
    if (connection === "open") console.log("[ONLINE] balisy terhubung.");

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.error("[LOGOUT] Sesi keluar. Hapus folder session lalu pairing ulang.");
        process.exit(1);
      }
      console.log("[RECONNECT] Mencoba menghubungkan kembali dalam 3 detik...");
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => connect().catch(console.error), 3000);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      const text = getText(msg);
      const chat = msg.key.remoteJid;
      if (!text.startsWith(config.prefix)) continue;

      const command = text.slice(config.prefix.length).trim().split(/\s+/)[0]?.toLowerCase();
      if (command === "ping") {
        await sock.sendMessage(chat, { text: "Pong! balisy aktif." }, { quoted: msg });
      } else if (command === "menu") {
        await sock.sendMessage(chat, {
          text: "╭━━〔 Kingzikii/balisy 〕\n┃ /menu — Daftar command\n┃ /ping — Cek status bot\n╰━━━━━━━━━━━━━━━━━━━━"
        }, { quoted: msg });
      }
    }
  });

  if (!state.creds.registered) {
    try {
      const code = await sock.requestPairingCode(config.phoneNumber);
      console.log("\nPAIRING CODE:", code);
      console.log("WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon.");
      console.log("Jangan bagikan kode pairing kepada siapa pun.\n");
    } catch (err) {
      console.error("[PAIRING ERROR]", err?.message || err);
    }
  }
}

console.log("=== Kingzikii/balisy | WhatsApp Pairing ===");
connect().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});

process.on("SIGINT", () => {
  console.log("\nbalisy dihentikan.");
  process.exit(0);
});
