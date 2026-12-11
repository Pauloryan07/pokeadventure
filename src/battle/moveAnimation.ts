import { PlayerPokemon } from './types';

export interface MoveAnimationParticipant {
  side: 'PLAYER' | 'OPPONENT';
  pokemon: PlayerPokemon;
  element?: HTMLElement | null;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Hook assíncrono isolado para executar a animação visual de um ataque em batalha.
 *
 * Placeholder estruturado com pequeno delay, preparado para receber animações
 * visuais específicas por `moveId` no mapa/arena em uma task futura.
 */
export async function playMoveAnimation(
  moveId: string,
  attacker: MoveAnimationParticipant,
  defender: MoveAnimationParticipant
): Promise<void> {
  const atkEl = attacker.element ?? null;
  const defEl = defender.element ?? null;

  if (atkEl) {
    atkEl.dataset.lastMove = moveId;
    atkEl.classList.add('is-attacking');
    await waitMs(140);
    atkEl.classList.remove('is-attacking');
  } else {
    // Placeholder leve para combate em tempo real no mapa (não trava a movimentação)
    await waitMs(120);
  }

  if (defEl && defEl !== atkEl) {
    defEl.classList.add('is-hit');
    await waitMs(140);
    defEl.classList.remove('is-hit');
  }
}
