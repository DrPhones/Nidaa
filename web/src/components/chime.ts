"use client";

let context: AudioContext | null = null;

/** Browsers only allow sound after a tap: call this from a click handler once. */
export function unlockSound(): void {
  if (!context) context = new AudioContext();
  if (context.state === "suspended") void context.resume();
}

export function soundUnlocked(): boolean {
  return context !== null && context.state === "running";
}

/** A short two-tone chime, repeated `times` times. Silent if sound is still locked. */
export function chime(times = 3): void {
  if (!context || context.state !== "running") return;
  const start = context.currentTime;
  for (let i = 0; i < times; i++) {
    for (const [offset, frequency] of [
      [0, 880],
      [0.18, 1320],
    ] as const) {
      const at = start + i * 0.7 + offset;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.3);
    }
  }
}
