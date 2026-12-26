"use client";

interface NativeAlarmBridge {
  play?: () => void;
  stop?: () => void;
}

declare global {
  interface Window {
    KitaPesanAlarm?: NativeAlarmBridge;
  }
}

let webAudioCtx: AudioContext | null = null;
let webRepeatTimer: ReturnType<typeof setTimeout> | null = null;

function playWebChimeOnce() {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (!webAudioCtx) {
      webAudioCtx = new AudioCtx();
    }
    if (webAudioCtx.state === "suspended") {
      webAudioCtx.resume().catch(() => {});
    }

    const now = webAudioCtx.currentTime;
    const notes: Array<[number, number, number]> = [
      [0.0, 0.3, 880],
      [0.18, 0.4, 1174.66],
      [0.75, 0.3, 880],
      [0.93, 0.45, 1318.51],
    ];

    for (const [offset, duration, freq] of notes) {
      const osc = webAudioCtx.createOscillator();
      const gain = webAudioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.35, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + duration);
      osc.connect(gain);
      gain.connect(webAudioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
    }
  } catch {
    // Abaikan jika browser memblokir autoplay audio sebelum interaksi
  }
}

/**
 * Memutar dering keras pesanan masuk:
 * - Di APK Android: memakai jalur native USAGE_ALARM (tembus mode senyap/bisu).
 * - Di Web/PWA: memakai Web Audio API + getar perangkat.
 */
export function playOrderAlarm() {
  if (typeof window === "undefined") return;

  if (window.KitaPesanAlarm?.play) {
    try {
      window.KitaPesanAlarm.play();
      return;
    } catch {
      // fallback ke Web Audio
    }
  }

  stopOrderAlarm();
  playWebChimeOnce();
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate([400, 180, 400, 180, 500]);
    } catch {
      // ignore
    }
  }

  // Ulangi sekali lagi 2 detik kemudian agar terdengar jelas
  webRepeatTimer = setTimeout(() => {
    playWebChimeOnce();
    webRepeatTimer = null;
  }, 2000);
}

export function stopOrderAlarm() {
  if (typeof window === "undefined") return;

  if (window.KitaPesanAlarm?.stop) {
    try {
      window.KitaPesanAlarm.stop();
    } catch {
      // ignore
    }
  }

  if (webRepeatTimer) {
    clearTimeout(webRepeatTimer);
    webRepeatTimer = null;
  }

  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(0);
    } catch {
      // ignore
    }
  }
}
