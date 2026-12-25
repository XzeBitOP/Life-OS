"use client";

type SoundName = "chime" | "quest" | "level";

let ctx: AudioContext | null = null;

function audio() {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

function tone(context: AudioContext, freq: number, start: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const osc = context.createOscillator();
  const amp = context.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.02);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(amp);
  amp.connect(context.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

export async function playSound(name: SoundName, volume: number, muted: boolean) {
  if (muted || volume <= 0) return;
  const context = audio();
  if (context.state === "suspended") await context.resume();
  const now = context.currentTime;
  const gain = Math.max(0.02, Math.min(1, volume)) * 0.18;
  if (name === "chime") {
    tone(context, 880, now, 0.18, gain);
    tone(context, 1320, now + 0.12, 0.28, gain * 0.8);
  } else if (name === "quest") {
    tone(context, 523, now, 0.12, gain, "triangle");
    tone(context, 659, now + 0.1, 0.12, gain, "triangle");
    tone(context, 784, now + 0.2, 0.22, gain, "triangle");
  } else {
    [392, 523, 659, 784, 1046].forEach((freq, index) => {
      tone(context, freq, now + index * 0.09, 0.22, gain);
    });
  }
}
