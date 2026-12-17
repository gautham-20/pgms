const webpush = require("web-push");

webpush.setVapidDetails(
    process.env.VAPID_EMAIL,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
);

async function sendPush(subscription, title, message) {

    await webpush.sendNotification(
        subscription,
        JSON.stringify({
            title: title,
            message: message
        })
    );

}

module.exports = sendPush;