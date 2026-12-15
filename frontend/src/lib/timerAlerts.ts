/**
 * How a finished timer gets the cook's attention: a beep, a vibration and a device
 * notification — each only where the browser and the user's settings allow it.
 */

let audioContext: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Context =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  try {
    audioContext ??= new Context();
    return audioContext;
  } catch {
    return null;
  }
}

/**
 * Browsers only allow sound after the user interacted with the page; starting a timer is
 * such an interaction, so the audio is unlocked then.
 */
export function unlockTimerSound() {
  const audio = context();
  if (audio?.state === 'suspended') void audio.resume().catch(() => {});
}

export function playTimerSound() {
  const audio = context();
  if (!audio) return;
  try {
    const start = audio.currentTime;
    for (let beep = 0; beep < 3; beep += 1) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      const at = start + beep * 0.4;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.32);
    }
  } catch {
    // Sound is a nice-to-have; the on-screen alert is always shown.
  }
}

export function vibrateForTimer() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
  } catch {
    // Not supported.
  }
}

/** Asks for permission to show device notifications, only when it was never asked. */
export function requestTimerNotifications() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
  try {
    void Promise.resolve(Notification.requestPermission()).catch(() => {});
  } catch {
    // Old Safari throws for the promise form; the in-app alert still works.
  }
}

export async function notifyTimerFinished(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const options: NotificationOptions = { body, tag: `timer-${title}`, requireInteraction: true };
  try {
    new Notification(title, options);
    return;
  } catch {
    // Android Chrome only allows notifications through the service worker.
  }
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.showNotification(title, options);
  } catch {
    // No way to notify; the in-app alert is still there.
  }
}
