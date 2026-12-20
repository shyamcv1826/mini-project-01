/* MediBridge Medication Reminder Service Worker */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'MediBridge Dose Reminder',
    body: 'It is time to take your scheduled medication.',
    tag: 'medibridge-dose',
    data: {},
  };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    // Use default copy
  }
  const hasReminder = Boolean(payload.data && payload.data.reminderId);
  const options = {
    body: payload.body,
    tag: payload.tag,
    icon: '/images/medibridge-logo.jpg',
    badge: '/images/medibridge-logo.jpg',
    requireInteraction: true,
    data: payload.data || {},
    actions: hasReminder
      ? [
          { action: 'snooze', title: `Snooze (${payload.data.snoozeMinutes || 15} min)` },
          { action: 'taken', title: 'Mark Taken' },
        ]
      : [],
  };
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const action = event.action || '';
  const data = notification.data || {};
  notification.close();

  const snoozeMinutes = Number(data.snoozeMinutes) > 0 ? Number(data.snoozeMinutes) : 15;
  const reminderId = Number(data.reminderId) || 0;
  const scheduledDate = typeof data.scheduledDate === 'string' ? data.scheduledDate : '';
  const scheduledTime = typeof data.scheduledTime === 'string' ? data.scheduledTime : '';
  const triggerAt = Date.now() + snoozeMinutes * 60 * 1000;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      if (action === 'snooze' || action === 'taken') {
        const message = {
          type: 'MEDIBRIDGE_ALARM_ACTION',
          action,
          reminderId,
          scheduledDate,
          scheduledTime,
          snoozeMinutes,
          triggerAt,
        };
        if (clientList.length > 0) {
          for (const client of clientList) {
            client.postMessage(message);
          }
          if ('focus' in clientList[0]) {
            await clientList[0].focus();
          }
          return;
        }
        const params = new URLSearchParams({
          alarmAction: action,
          reminderId: String(reminderId),
          scheduledDate,
          scheduledTime,
          snoozeMinutes: String(snoozeMinutes),
          triggerAt: String(triggerAt),
        });
        return self.clients.openWindow(`/?${params.toString()}`);
      }

      if (clientList.length > 0) {
        return clientList[0].focus();
      }
      return self.clients.openWindow('/');
    }),
  );
});
