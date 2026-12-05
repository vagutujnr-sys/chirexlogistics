let audioContext: AudioContext | null = null;

export async function activateNotificationSound() {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined") {
    return false;
  }

  audioContext ??= new window.AudioContext();
  if (audioContext.state !== "running") {
    await audioContext.resume();
  }
  return audioContext.state === "running";
}

export function playNotificationSound() {
  if (!audioContext || audioContext.state !== "running") return false;

  const startTime = audioContext.currentTime;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, startTime);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(0.06, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(startTime);
  oscillator.stop(startTime + 0.19);
  return true;
}
