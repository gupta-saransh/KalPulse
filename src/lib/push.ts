import { api, ApiFail } from "./api.js";

export type ReminderState = "on" | "off" | "blocked" | "install" | "unsupported";

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches;
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The registration, or nothing in development, where there is no service worker. */
const worker = async () => (supported() ? await navigator.serviceWorker.getRegistration() : undefined);
const save = (subscription: PushSubscription) => api.post("/push/devices", subscription.toJSON());

export async function currentDevice(): Promise<{ state: ReminderState; endpoint: string | null }> {
  const state = (value: ReminderState, endpoint: string | null = null) => ({ state: value, endpoint });
  // On iPhone, notifications exist only in the app on the Home Screen.
  if (isApple() && !isInstalled()) return state("install");
  const registration = await worker();
  if (!registration) return state("unsupported");
  if (Notification.permission === "denied") return state("blocked");
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription || Notification.permission !== "granted") return state("off");
  // The server may have forgotten this phone. Saving again is harmless.
  await save(subscription);
  return state("on", subscription.endpoint);
}

export async function enableReminders(publicKey: string): Promise<void> {
  // Safari only asks right after a tap, so this comes before anything that waits.
  if ((await Notification.requestPermission()) !== "granted") return;
  const registration = await navigator.serviceWorker.ready;
  // A subscription made with another key cannot be used.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  try {
    await save(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
  } catch (error) {
    if (error instanceof ApiFail) throw error;
    throw new ApiFail(0, "push_refused", "Your phone did not turn reminders on. Check your connection and try again.");
  }
}

/** Also used at logout, so the next person on this phone gets no reminders meant for someone else. */
export async function forgetDevice(): Promise<void> {
  const subscription = await (await worker())?.pushManager.getSubscription();
  if (!subscription) return;
  await api.post("/push/devices/remove", { endpoint: subscription.endpoint }).catch(() => undefined);
  await subscription.unsubscribe();
}
