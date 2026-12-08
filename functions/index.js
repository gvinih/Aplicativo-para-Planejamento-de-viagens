const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const Holidays = require("date-holidays");

initializeApp();

const db = getFirestore();
const holidays = new Holidays("BR");

function getSaoPauloDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

function isBusinessDay(date) {
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !holidays.isHoliday(date);
}

function isFifthBusinessDay(year, month) {
  let count = 0;
  for (let day = 1; day <= 31; day += 1) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1) break;
    if (isBusinessDay(date)) {
      count += 1;
      if (count === 5) return day;
    }
  }
  return null;
}

function shouldSendReminder({ year, month, day }) {
  if (year === 2026 && month === 12 && day === 8) return true;
  if (day === 20) return true;
  return day === isFifthBusinessDay(year, month);
}

async function sendReminderToCouples() {
  const snapshot = await db.collection("couples").get();
  const tokens = [...new Set(snapshot.docs.flatMap((doc) => doc.get("notificationTokens") || []))];
  if (!tokens.length) {
    console.log("Nenhum aparelho inscrito para notificações.");
    return;
  }

  for (let index = 0; index < tokens.length; index += 500) {
    const batch = tokens.slice(index, index + 500);
    const response = await getMessaging().sendEachForMulticast({
      tokens: batch,
      notification: {
        title: "Lembrete de depósito",
        body: "Hoje é dia de fazer e registrar o depósito do planejamento de vocês."
      },
      data: { url: "https://gvinih.github.io/Aplicativo-para-Planejamento-de-viagens/" },
      webpush: {
        fcmOptions: { link: "https://gvinih.github.io/Aplicativo-para-Planejamento-de-viagens/" }
      }
    });
    console.log(`Notificações enviadas: ${response.successCount}; falhas: ${response.failureCount}`);
  }
}

exports.depositReminder = onSchedule(
  { schedule: "0 14 * * *", timeZone: "America/Sao_Paulo", region: "southamerica-east1" },
  async () => {
    const today = getSaoPauloDateParts();
    if (shouldSendReminder(today)) await sendReminderToCouples();
  }
);
