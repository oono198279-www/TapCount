const SETTINGS_KEY = "tapcount-speech";
const DEFAULT_SETTINGS = { enabled: false, rate: 1.3, interval: 1 };

export function loadSpeechSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    return {
      enabled: saved?.enabled === true,
      rate: Number.isFinite(saved?.rate) && saved.rate >= 0.5 && saved.rate <= 2 ? saved.rate : DEFAULT_SETTINGS.rate,
      interval: [1, 5, 10, 100].includes(saved?.interval) ? saved.interval : DEFAULT_SETTINGS.interval,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSpeechSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Reading counts still works for this session when storage is unavailable.
  }
}

export function createCountSpeech(onAvailabilityChange) {
  const synth = window.speechSynthesis;
  const supported = Boolean(synth && window.SpeechSynthesisUtterance);
  let voice;
  let active;
  let latest;

  function refreshVoice() {
    if (supported) {
      voice = synth.getVoices().find((candidate) => candidate.localService === true && /^ja(-|$)/i.test(candidate.lang));
    }
    onAvailabilityChange(Boolean(voice));
  }

  function stop() {
    latest = undefined;
    if (!active) return;
    active = undefined;
    synth.cancel();
  }

  function play(count, rate) {
    const utterance = new SpeechSynthesisUtterance(String(count));
    utterance.lang = "ja-JP";
    utterance.voice = voice;
    utterance.rate = rate;
    active = utterance;
    const finish = () => {
      if (active !== utterance) return;
      active = undefined;
      const next = latest;
      latest = undefined;
      if (next && voice) play(next.count, next.rate);
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    try {
      synth.speak(utterance);
    } catch {
      finish();
    }
  }

  function read(count, rate) {
    if (!voice) refreshVoice();
    if (!voice) return;
    // Let the current number finish. Keep just one replacement outside the browser queue.
    if (active && (synth.speaking || synth.pending)) {
      latest = { count, rate };
    } else {
      latest = undefined;
      play(count, rate);
    }
  }

  function voicesChanged() {
    refreshVoice();
    if (!voice) stop();
  }

  if (supported) synth.addEventListener("voiceschanged", voicesChanged);
  return { refreshVoice, read, stop };
}
