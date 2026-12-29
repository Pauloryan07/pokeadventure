import './kaienIntro.css';

export function playKaienIntro(playerName: string, avatarUrl?: string): Promise<void> {
  return new Promise(resolve => {
    const root = document.createElement('div');
    root.className = 'k-root';
    root.innerHTML = `<div class="k-stage">
      <div class="k-slash"></div><div class="k-lines"></div><div class="k-name">KAIEN</div>
      <div class="k-fire"></div>
      <div class="k-sprite"><img src="/assets/characters/kaien-intro.png" alt="Kaien"></div>
      <div class="k-embers"></div><div class="k-title">LÍDER DE GINÁSIO<b>Tipo fogo</b><i></i></div>
      <div class="k-vs">VS</div><div class="k-player"><div class="k-ph"></div><div><small>DESAFIANTE</small><strong></strong></div></div>
      <div class="k-dialog"><span>O Líder <em>Kaien</em> quer batalhar! Sinta o calor!</span></div>
      <div class="k-shutter l"></div><div class="k-shutter r"></div><div class="k-flash"></div>
    </div>`;
    const fire = root.querySelector('.k-fire')!;
    for (let i = 0; i < 14; i++) {
      const el = document.createElement('i');
      el.setAttribute('style', `--h:${35 + i * 17 % 45}%;--c:${['#b3160c','#ff6a13','#ffc83d'][i % 3]};--d:-${i / 14}s`);
      fire.append(el);
    }
    const embers = root.querySelector('.k-embers')!;
    for (let i = 0; i < 36; i++) {
      const el = document.createElement('i');
      el.setAttribute('style', `left:${i * 37 % 100}%;--s:${3 + i % 6}px;--t:${1.6 + i % 5 * .35}s;--d:-${i % 4}s;--x:30px`);
      embers.append(el);
    }
    root.querySelector('strong')!.textContent = playerName.toUpperCase();
    const photo = root.querySelector<HTMLElement>('.k-ph')!;
    if (avatarUrl) photo.style.backgroundImage = `url("${avatarUrl}")`;
    else photo.textContent = playerName[0]?.toUpperCase() ?? '?';
    document.body.append(root);
    const stage = root.firstElementChild as HTMLElement;
    void stage.offsetWidth;
    stage.classList.add('go');
    window.setTimeout(() => { root.remove(); resolve(); }, 6800);
  });
}
