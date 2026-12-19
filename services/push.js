const webpush = require("web-push");

function safeEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    const hosts = new Set([
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "web.push.apple.com",
      "wns.windows.com",
      "notify.windows.com",
    ]);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      (hosts.has(url.hostname) ||
        /^(?:[a-z0-9-]+\.)+(?:push\.apple\.com|notify\.windows\.com)$/.test(
          url.hostname,
        ))
    );
  } catch {
    return false;
  }
}
function enabled() {
  return Boolean(
    process.env.VAPID_EMAIL &&
    process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY,
  );
}

if (enabled()) {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
}

async function deliver(userId, message) {
  if (!enabled() || !userId) return;
  const { PushSubscription } = require("../models");
  const subscriptions = await PushSubscription.findAll({
    where: { user_id: userId },
  });
  await Promise.allSettled(
    subscriptions.map(async (item) => {
      if (!safeEndpoint(item.endpoint)) return;
      try {
        await webpush.sendNotification(
          {
            endpoint: item.endpoint,
            keys: { p256dh: item.p256dh, auth: item.auth },
          },
          JSON.stringify({ title: "PGMS", message }),
        );
      } catch (error) {
        if ([404, 410].includes(error.statusCode)) await item.destroy();
        else console.error("Push delivery:", error.message);
      }
    }),
  );
}

module.exports = { enabled, deliver, safeEndpoint };
