// HTTP handlers for the notification feature.
export function createNotificationController(context) {
  const { store, fail } = context;
  return {
    getNotifications: (req, res) => res.json({ notifications: store.notifications.filter(n => n.userId === req.user.id) }),
    postNotificationsReadAll: (req, res) => {
    for (const notification of store.notifications.filter(item => item.userId === req.user.id)) notification.read = true;
    res.json({ updated: true });
  },
    postNotificationsByIdRead: (req, res) => {
    const notification = store.notifications.find(item => item.id === req.params.id && item.userId === req.user.id);
    if (!notification) return fail(res, 404, 'Notification not found.');
    notification.read = true;
    res.json({ notification });
  }
  };
}
