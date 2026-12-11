import './wildEncounterIntro.css';

export interface WildEncounterOptions {
  kind?: 'WILD' | 'TRAINER' | 'PLAYER';
  nome: string;
  spriteUrl: string;
  fallbackSpriteUrl?: string;
  opponentSpriteUrl?: string;
  playerAvatarUrl?: string;
  opponentAvatarUrl?: string;
  message?: string;
  nomeDoJogador: string;
  nomeDoRival: string;
  onPrepararBatalha: () => Promise<boolean>;
  onBatalhar: () => void;
  onCorrer: () => void;
}

interface ActiveRun {
  root: HTMLElement;
  active: boolean;
  versusStarted: boolean;
  timers: Set<() => void>;
  animations: Set<Animation>;
  audio: CinematicAudio | null;
}

let currentRun: ActiveRun | null = null;
let audioContext: AudioContext | null = null;
let muted = false;

function unlockAudio() {
  if (!audioContext) {
    const AudioContextConstructor = window.AudioContext
      ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) return;
    try {
      audioContext = new AudioContextConstructor();
    } catch {
      return;
    }
  }
  if (audioContext.state === 'suspended') void audioContext.resume();
  if (audioContext && currentRun && !currentRun.audio) currentRun.audio = new CinematicAudio(audioContext);
}

// The context is created only from a user touch/click, as required by browsers.
document.addEventListener('pointerdown', unlockAudio, { capture: true });

class CinematicAudio {
  private readonly master: GainNode;
  private readonly send: GainNode;
  private readonly nodes = new Set<AudioNode>();
  private readonly sources = new Set<AudioScheduledSourceNode>();

  constructor(private readonly context: AudioContext) {
    this.master = context.createGain();
    this.master.gain.value = muted ? 0 : 0.9;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    this.send = context.createGain();
    this.send.gain.value = 0.55;
    const impulse = context.createBuffer(2, Math.floor(context.sampleRate * 2.8), context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.6);
    }
    const reverb = context.createConvolver();
    reverb.buffer = impulse;
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 3500;
    this.send.connect(reverb);
    reverb.connect(lowpass);
    lowpass.connect(this.master);
    this.master.connect(compressor);
    compressor.connect(context.destination);
    [this.master, compressor, this.send, reverb, lowpass].forEach((node) => this.nodes.add(node));
  }

  setMuted(value: boolean) {
    muted = value;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.context.currentTime, 0.035);
  }

  private track<T extends AudioNode>(node: T): T { this.nodes.add(node); return node; }
  private trackSource<T extends AudioScheduledSourceNode>(source: T): T {
    this.sources.add(source);
    source.addEventListener('ended', () => this.sources.delete(source), { once: true });
    return source;
  }

  private voice(frequency: number, at: number, duration: number, options: {
    type?: OscillatorType; f2?: number; volume?: number; attack?: number; cutoff?: number; cutoff2?: number;
    detune?: number[]; send?: boolean;
  } = {}) {
    const filter = this.track(this.context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(options.cutoff ?? 2000, at);
    filter.frequency.exponentialRampToValueAtTime(options.cutoff2 ?? options.cutoff ?? 2000, at + duration);
    const gain = this.track(this.context.createGain());
    const volume = options.volume ?? 0.1;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + (options.attack ?? 0.01));
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    filter.connect(gain);
    gain.connect(this.master);
    if (options.send) gain.connect(this.send);
    (options.detune ?? [0]).forEach((detune) => {
      const oscillator = this.trackSource(this.track(this.context.createOscillator()));
      oscillator.type = options.type ?? 'sawtooth';
      oscillator.frequency.setValueAtTime(frequency, at);
      if (options.f2) oscillator.frequency.exponentialRampToValueAtTime(options.f2, at + duration);
      oscillator.detune.value = detune;
      oscillator.connect(filter);
      oscillator.start(at);
      oscillator.stop(at + duration + 0.05);
    });
  }

  private noise(at: number, duration: number, volume: number, low: number, high: number, attack = 0, send = false) {
    const length = Math.max(1, Math.floor(this.context.sampleRate * duration));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const source = this.trackSource(this.track(this.context.createBufferSource()));
    source.buffer = buffer;
    const filter = this.track(this.context.createBiquadFilter());
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(low, at);
    filter.frequency.exponentialRampToValueAtTime(high, at + duration);
    const gain = this.track(this.context.createGain());
    if (attack) {
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(volume, at + attack);
    } else gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    if (send) gain.connect(this.send);
    source.start(at);
  }

  private timp(at: number, volume = 0.7) {
    this.voice(95, at, 0.9, { type: 'sine', f2: 48, volume, attack: 0.003, cutoff: 900, send: true });
    this.noise(at, 0.12, volume * 0.5, 300, 120);
  }
  private boom(at: number, volume = 0.9) {
    this.voice(70, at, 1.6, { type: 'sine', f2: 24, volume, attack: 0.004, cutoff: 600, send: true });
    this.noise(at, 0.9, volume * 0.5, 900, 90, 0, true);
  }
  private brass(frequencies: number[], at: number, duration: number, volume: number, attack: number) {
    frequencies.forEach((frequency) => this.voice(frequency, at, duration, {
      type: 'sawtooth', volume, attack, cutoff: 500, cutoff2: 2400, detune: [-9, 0, 9], send: true,
    }));
  }
  private strings(frequencies: number[], at: number, duration: number, volume: number) {
    frequencies.forEach((frequency) => this.voice(frequency, at, duration, {
      type: 'sawtooth', volume, attack: duration * 0.4, cutoff: 900, cutoff2: 1900,
      detune: [-11, -4, 5, 12], send: true,
    }));
  }

  encounterFlash() {
    const at = this.context.currentTime + 0.02;
    this.noise(at, 0.9, 0.35, 200, 8000, 0.8, true);
    this.brass([110, 165, 220], at, 1.2, 0.08, 0.6);
    this.boom(at + 0.7, 0.8);
  }

  appear() {
    const at = this.context.currentTime + 0.02;
    this.noise(at, 0.9, 0.25, 500, 3000, 0.3, true);
    this.timp(at + 0.6, 0.7);
    this.brass([110, 165, 220], at + 0.5, 1.6, 0.07, 0.25);
  }

  versus() {
    const start = this.context.currentTime + 0.05;
    this.boom(start, 1);
    this.noise(start, 2.4, 0.35, 9000, 3500, 0, true);
    this.voice(55, start, 7, { type: 'sawtooth', volume: 0.16, attack: 1.4, cutoff: 160, cutoff2: 260, detune: [-6, 6], send: true });
    this.noise(start + 0.4, 1.2, 0.25, 200, 3000, 1, true);
    this.noise(start + 0.9, 1.1, 0.28, 400, 2500, 0.3, true);
    this.timp(start + 0.9, 0.5);
    const notes = [110, 110, 165, 110, 110, 196, 110, 165];
    for (let i = 0; i < 13; i++) this.voice(notes[i % notes.length], start + 1.2 + i * 0.22, 0.16, {
      type: 'sawtooth', volume: 0.03 + i * 0.0035, attack: 0.01, cutoff: 900, cutoff2: 500, send: true,
    });
    this.timp(start + 2.3, 0.55);
    this.timp(start + 2.9, 0.6);
    this.strings([220, 261.6, 329.6, 440], start + 1.5, 2.7, 0.05);
    this.brass([110, 165, 220], start + 2.6, 1.7, 0.08, 0.9);
    this.noise(start + 2.8, 1.4, 0.3, 300, 9000, 1.25, true);
    const hit = start + 4.2;
    this.boom(hit, 1.1);
    this.timp(hit, 0.8);
    this.noise(hit, 2.6, 0.4, 9000, 3000, 0, true);
    this.brass([220, 261.6, 330, 440, 523], hit, 2.4, 0.1, 0.03);
    this.voice(55, hit, 3, { type: 'sine', volume: 0.5, attack: 0.02, cutoff: 300, send: true });
    this.strings([220, 330, 440, 523], hit, 3.2, 0.07);
    for (let i = 0; i < 6; i++) this.timp(hit + 0.5 + i * 0.2, 0.2 + i * 0.02);
    [[659, 0.5, 0.6], [880, 1.1, 0.6], [784, 1.7, 0.4], [659, 2.1, 0.4], [1047, 2.5, 1.1]].forEach(([frequency, offset, duration]) => {
      this.voice(frequency, hit + offset, duration + 0.4, { type: 'sawtooth', volume: 0.07, attack: 0.04, cutoff: 1500, cutoff2: 2800, detune: [-8, 8], send: true });
    });
    const tail = start + 7.2;
    this.strings([220, 261.6, 330], tail, 2.6, 0.05);
    this.noise(tail + 0.6, 1.2, 0.3, 3000, 250, 0.2, true);
    this.voice(220, tail + 1.2, 1.6, { type: 'sine', f2: 55, volume: 0.2, attack: 0.1, cutoff: 600, send: true });
    this.noise(tail + 1.2, 1.2, 0.1, 5000, 800, 0.8, true);
    this.boom(tail + 2.2, 0.45);
  }

  escape() {
    const at = this.context.currentTime + 0.05;
    this.noise(at, 0.3, 0.35, 1500, 5000, 0.05, true);
    let time = at + 0.3;
    let gap = 0.15;
    for (let i = 0; i < 14; i++) {
      this.noise(time, 0.07, 0.45, i % 2 ? 500 : 350, 120);
      this.voice(95, time, 0.09, { type: 'sine', f2: 45, volume: 0.35, attack: 0.002, cutoff: 400 });
      time += gap;
      gap = Math.max(0.08, gap * 0.93);
    }
    this.noise(time, 0.9, 0.3, 300, 5000, 0.2, true);
  }

  typing() {
    if (audioContext) this.noise(audioContext.currentTime, 0.02, 0.025, 3500, 2500);
  }

  dispose() {
    try {
      this.master.gain.cancelScheduledValues(this.context.currentTime);
      this.master.gain.setValueAtTime(0, this.context.currentTime);
      for (const source of this.sources) { try { source.stop(); } catch { /* já finalizado */ } }
      for (const node of this.nodes) { try { node.disconnect(); } catch { /* já desconectado */ } }
    } finally {
      this.sources.clear();
      this.nodes.clear();
    }
  }
}

function wait(run: ActiveRun, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let timer = 0;
    const cancel = () => {
      window.clearTimeout(timer);
      run.timers.delete(cancel);
      resolve(false);
    };
    timer = window.setTimeout(() => {
      run.timers.delete(cancel);
      resolve(run.active);
    }, ms);
    run.timers.add(cancel);
  });
}

function animate(run: ActiveRun, element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Promise<boolean> {
  if (!run.active) return Promise.resolve(false);
  const animation = element.animate(keyframes, options);
  run.animations.add(animation);
  return animation.finished.then(() => {
    run.animations.delete(animation);
    return run.active;
  }).catch(() => {
    run.animations.delete(animation);
    return false;
  });
}

function makeMarkup(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'wild-encounter';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Apresentação de batalha');
  root.innerHTML = `
    <button class="wild-encounter__mute" type="button" aria-label="Silenciar áudio">SOM: LIGADO</button>
    <section class="wild-encounter__scene" aria-hidden="true">
      <div class="wild-encounter__sky"></div><div class="wild-encounter__field"></div>
      <div class="wild-encounter__platform"></div><div class="wild-encounter__player-platform"></div>
      <div class="wild-encounter__slot"><img data-role="sprite" alt=""></div>
    </section>
    <section class="wild-encounter__versus" aria-hidden="true">
      <div class="wild-encounter__versus-shake">
        <div class="wild-encounter__side wild-encounter__side--blue"><div class="wild-encounter__stripes"></div></div>
        <div class="wild-encounter__side wild-encounter__side--red"><div class="wild-encounter__stripes"></div></div>
        <span class="wild-encounter__tag wild-encounter__tag--left">DESAFIANTE</span>
        <img class="wild-encounter__portrait wild-encounter__portrait--left" data-role="player-avatar" alt="Foto do desafiante" />
        <span class="wild-encounter__name wild-encounter__name--left" data-role="player-name"></span>
        <span class="wild-encounter__tag wild-encounter__tag--right">ADVERSÁRIO</span>
        <img class="wild-encounter__portrait wild-encounter__portrait--right" data-role="opponent-avatar" alt="Foto do adversário" />
        <img class="wild-encounter__opponent-sprite" data-role="opponent-sprite" alt="Pokémon adversário" hidden />
        <span class="wild-encounter__name wild-encounter__name--right" data-role="rival-name"></span>
        <strong class="wild-encounter__vs">VS</strong>
      </div>
      <div class="wild-encounter__bars wild-encounter__bars--top"></div>
      <div class="wild-encounter__bars wild-encounter__bars--bottom"></div>
      <div class="wild-encounter__pixels" data-role="pixels"></div>
    </section>
    <div class="wild-encounter__escape" hidden>VOCE FUGIU EM SEGURANCA!</div>
    <div class="wild-encounter__flash"></div>`;
  const pixels = root.querySelector<HTMLElement>('[data-role="pixels"]')!;
  for (let i = 0; i < 240; i++) {
    const pixel = document.createElement('i');
    pixel.style.setProperty('--delay', `${(1.9 + Math.random() * 0.7).toFixed(2)}s`);
    pixels.appendChild(pixel);
  }
  return root;
}

function cleanup(run: ActiveRun) {
  if (!run.active) return;
  run.active = false;
  run.timers.forEach((cancel) => cancel());
  run.timers.clear();
  run.animations.forEach((animation) => animation.cancel());
  run.animations.clear();
  run.audio?.dispose();
  run.root.remove();
  if (currentRun === run) currentRun = null;
}

function finish(run: ActiveRun, result: 'battle' | 'run', callbacks: WildEncounterOptions) {
  if (!run.active) return;
  cleanup(run);
  if (result === 'battle') callbacks.onBatalhar();
  else callbacks.onCorrer();
}

export function mostrarSprite(url: string) {
  if (!currentRun) return;
  const image = currentRun.root.querySelector<HTMLImageElement>('[data-role="sprite"]');
  if (image) image.src = url;
}

export function iniciarEncontro(options: WildEncounterOptions): { cancelar: () => void } {
  if (currentRun) cleanup(currentRun);
  const mount = document.getElementById('game') ?? document.body;
  const root = makeMarkup();
  mount.appendChild(root);
  const run: ActiveRun = {
    root,
    active: true,
    versusStarted: false,
    timers: new Set(),
    animations: new Set(),
    audio: audioContext ? new CinematicAudio(audioContext) : null,
  };
  currentRun = run;
  const spriteImage = root.querySelector<HTMLImageElement>('[data-role="sprite"]')!;
  spriteImage.alt = options.nome;
  spriteImage.classList.toggle('is-trainer', options.kind === 'TRAINER' || options.kind === 'PLAYER');
  mostrarSprite(options.spriteUrl);

  const flash = root.querySelector<HTMLElement>('.wild-encounter__flash')!;
  const scene = root.querySelector<HTMLElement>('.wild-encounter__scene')!;
  const slot = root.querySelector<HTMLElement>('.wild-encounter__slot')!;
  const muteButton = root.querySelector<HTMLButtonElement>('.wild-encounter__mute')!;
  const versus = root.querySelector<HTMLElement>('.wild-encounter__versus')!;
  const playerAvatar = root.querySelector<HTMLImageElement>('[data-role="player-avatar"]')!;
  const opponentAvatar = root.querySelector<HTMLImageElement>('[data-role="opponent-avatar"]')!;
  const opponentSprite = root.querySelector<HTMLImageElement>('[data-role="opponent-sprite"]')!;
  const isPokemonEncounter = options.kind !== 'TRAINER' && options.kind !== 'PLAYER';
  root.classList.toggle('is-pokemon', isPokemonEncounter);
  root.setAttribute('aria-label', isPokemonEncounter ? 'Encontro com Pokémon' : options.kind === 'PLAYER' ? 'Desafio de jogador' : 'Desafio de treinador');
  playerAvatar.src = options.playerAvatarUrl ?? '/assets/profile-avatars/avatar-01.png';
  playerAvatar.alt = `Foto de ${options.nomeDoJogador || 'Treinador'}`;
  opponentAvatar.hidden = isPokemonEncounter;
  if (!isPokemonEncounter && options.opponentAvatarUrl) opponentAvatar.src = options.opponentAvatarUrl;
  opponentSprite.hidden = !isPokemonEncounter;
  opponentSprite.src = options.opponentSpriteUrl ?? options.spriteUrl;
  opponentSprite.onerror = () => {
    opponentSprite.onerror = null;
    opponentSprite.src = options.fallbackSpriteUrl ?? options.spriteUrl;
  };

  muteButton.textContent = muted ? 'SOM: MUDO' : 'SOM: LIGADO';
  muteButton.setAttribute('aria-label', muted ? 'Ativar áudio' : 'Silenciar áudio');
  muteButton.addEventListener('click', () => {
    unlockAudio();
    muted = !muted;
    run.audio?.setMuted(muted);
    muteButton.textContent = muted ? 'SOM: MUDO' : 'SOM: LIGADO';
    muteButton.setAttribute('aria-label', muted ? 'Ativar áudio' : 'Silenciar áudio');
  });

  async function startVersus() {
    if (!run.active || run.versusStarted) return;
    run.versusStarted = true;
    if (audioContext?.state === 'suspended') void audioContext.resume();
    run.audio?.versus();
    scene.style.display = 'none';
    scene.setAttribute('aria-hidden', 'true');
    versus.style.display = 'block';
    versus.setAttribute('aria-hidden', 'false');
    root.classList.add('is-versus');
    root.querySelector<HTMLElement>('[data-role="player-name"]')!.textContent = options.nomeDoJogador || 'Treinador';
    root.querySelector<HTMLElement>('[data-role="rival-name"]')!.textContent = options.nomeDoRival || options.nome;
    void versus.offsetWidth;
    versus.classList.add('is-playing');
    await animate(run, flash, [{ opacity: 0 }, { opacity: 1 }], { duration: 90, fill: 'forwards' });
    if (!run.active) return;
    await animate(run, flash, [{ opacity: 1 }, { opacity: 0 }], { duration: 650, easing: 'ease-out', fill: 'forwards' });
    if (!run.active) return;
    if (!await wait(run, 4100)) return;
    versus.classList.add('is-paused');
    const battleReady = await options.onPrepararBatalha();
    if (!run.active) return;
    if (!battleReady) return;
    versus.classList.remove('is-paused');
    versus.classList.add('is-dissolving');
    if (await wait(run, 2800)) finish(run, 'battle', options);
  }

  void (async () => {
    run.audio?.encounterFlash();
    if (!await animate(run, flash, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-in', fill: 'forwards' })) return;
    if (!run.active) return;
    scene.style.display = 'block';
    scene.setAttribute('aria-hidden', 'false');
    run.audio?.appear();
    slot.classList.add('is-entering');
    if (!await animate(run, flash, [{ opacity: 1 }, { opacity: 0 }], { duration: 1000, easing: 'ease-out', fill: 'forwards' })) return;
    if (!await wait(run, 620)) return;
    await startVersus();
  })();

  return { cancelar: () => cleanup(run) };
}
