import { store } from '../models/store.js';

export function notify(userId, message) {
  store.notifications.unshift({ id: store.createId('note'), userId, message, createdAt: Date.now() + store.offsetMs, read: false });
}
