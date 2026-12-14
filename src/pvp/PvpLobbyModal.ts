import './pvp.css';
import { pvpSocketService, type PvpConnectionState } from './pvpSocketService';
import type {
  PvpArenaTheme,
  PvpBattleStartPayload,
  PvpInviteReceivedPayload,
  PvpOnlinePlayer,
  PvpRoomSnapshot,
} from './pvpTypes';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface PvpUiCallbacks {
  getCurrentPlayerId: () => number | null;
  canStartPvpBattle: () => { ok: boolean; reason?: string };
  onModalVisibilityChange?: (open: boolean) => void;
  onBattleStart: (payload: PvpBattleStartPayload) => void;
}

type LobbyTab = 'rooms' | 'players';

export class PvpUiController {
  private callbacks: PvpUiCallbacks;
  private modalBackdrop: HTMLElement;
  private inviteToast: HTMLElement;
  private hudBadgeEl: HTMLElement | null = null;
  private hudButtonEl: HTMLButtonElement | null = null;

  private isOpen = false;
  private activeTab: LobbyTab = 'rooms';
  private selectedTheme: PvpArenaTheme | 'RANDOM' = 'RANDOM';
  private connectionState: PvpConnectionState = 'disconnected';
  private onlinePlayers: PvpOnlinePlayer[] = [];
  private currentRoom: PvpRoomSnapshot | null = null;
  private joinCodeInput = '';
  private copiedFeedback = false;
  private copiedTimer: number | null = null;
  private busy = false;
  private statusNotice: { text: string; tone: 'info' | 'error' | 'success' } | null = null;

  private activeInvite: PvpInviteReceivedPayload | null = null;
  private activeInviteDeadline = 0;
  private inviteErrorText: string | null = null;
  private inviteBusy = false;
  private inviteTickTimer: number | null = null;

  private unsubscribers: Array<() => void> = [];

  constructor(callbacks: PvpUiCallbacks) {
    this.callbacks = callbacks;

    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.id = 'pvp-lobby-backdrop';
    this.modalBackdrop.className = 'pvp-modal-backdrop';
    this.modalBackdrop.hidden = true;
    this.modalBackdrop.setAttribute('role', 'dialog');
    this.modalBackdrop.setAttribute('aria-modal', 'true');
    this.modalBackdrop.setAttribute('aria-label', 'Batalha PvP');
    document.body.appendChild(this.modalBackdrop);

    this.inviteToast = document.createElement('aside');
    this.inviteToast.id = 'pvp-invite-toast';
    this.inviteToast.className = 'pvp-invite-toast';
    this.inviteToast.hidden = true;
    this.inviteToast.setAttribute('aria-live', 'assertive');
    document.body.appendChild(this.inviteToast);

    this.modalBackdrop.addEventListener('click', this.handleModalClick);
    this.modalBackdrop.addEventListener('submit', this.handleModalSubmit);
    this.modalBackdrop.addEventListener('input', this.handleModalInput);
    this.inviteToast.addEventListener('click', this.handleInviteClick);
    window.addEventListener('keydown', this.handleKeyDown, true);

    this.bindSocketListeners();
    this.renderModal();
  }

  public attachHudLauncher(button: HTMLButtonElement | null, badge: HTMLElement | null): void {
    this.hudButtonEl = button;
    this.hudBadgeEl = badge;
    this.updateHudBadge();
  }

  public isModalOpen(): boolean {
    return this.isOpen;
  }

  public open(initialTab?: LobbyTab, preserveNotice = false): void {
    if (initialTab) this.activeTab = initialTab;
    this.isOpen = true;
    this.modalBackdrop.hidden = false;
    if (!preserveNotice) {
      this.statusNotice = null;
    }
    pvpSocketService.connect();
    pvpSocketService.requestPresence();
    this.renderModal();
    this.callbacks.onModalVisibilityChange?.(true);
  }

  public close(leaveLobbyIfWaiting = false): void {
    if (leaveLobbyIfWaiting && this.currentRoom && this.currentRoom.status === 'waiting') {
      void pvpSocketService.leaveRoom();
      this.currentRoom = null;
    }
    if (!this.isOpen) return;
    this.isOpen = false;
    this.modalBackdrop.hidden = true;
    this.callbacks.onModalVisibilityChange?.(false);
  }

  public resetSession(): void {
    this.close(true);
    this.clearIncomingInvite();
    this.currentRoom = null;
    this.onlinePlayers = [];
    this.statusNotice = null;
    this.updateHudBadge();
  }

  public destroy(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
    if (this.copiedTimer !== null) window.clearTimeout(this.copiedTimer);
    if (this.inviteTickTimer !== null) window.clearInterval(this.inviteTickTimer);
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.modalBackdrop.remove();
    this.inviteToast.remove();
  }

  private bindSocketListeners(): void {
    this.unsubscribers.push(
      pvpSocketService.onConnectionChange((state) => {
        this.connectionState = state;
        if (state === 'disconnected') {
          this.currentRoom = null;
        }
        this.updateHudBadge();
        if (this.isOpen) this.renderModal();
      }),
      pvpSocketService.on('pvp:presence_list', ({ players }) => {
        this.onlinePlayers = players;
        this.updateHudBadge();
        if (!this.isOpen) return;
        if (this.activeTab === 'players') {
          this.renderModal();
        } else {
          // Atualiza somente o contador da aba para não perder o foco do campo de código da sala
          const myId = this.callbacks.getCurrentPlayerId();
          const onlineCount = this.onlinePlayers.filter((p) => p.playerId !== myId).length;
          const countEl = this.modalBackdrop.querySelector<HTMLElement>('.pvp-tab-count');
          if (countEl) countEl.textContent = String(onlineCount);
        }
      }),
      pvpSocketService.on('pvp:room_updated', (room) => {
        this.currentRoom = room;
        if (this.isOpen) this.renderModal();
      }),
      pvpSocketService.on('pvp:room_closed', ({ reason }) => {
        this.currentRoom = null;
        this.setNotice(reason, 'error');
        if (this.isOpen) this.renderModal();
      }),
      pvpSocketService.on('pvp:match_ready', ({ roomCode }) => {
        this.setNotice(`Partida encontrada na sala ${roomCode}! Sincronizando equipes...`, 'success');
        if (this.isOpen) this.renderModal();
      }),
      pvpSocketService.on('pvp:invite_received', (invite) => {
        this.showIncomingInvite(invite);
      }),
      pvpSocketService.on('pvp:invite_result', (result) => {
        if (this.activeInvite && this.activeInvite.inviteId === result.inviteId && !result.accepted) {
          this.clearIncomingInvite();
        }
        if (result.accepted) {
          this.setNotice(`${result.targetUsername} aceitou o desafio! Preparando arena...`, 'success');
        } else if (result.reason) {
          this.setNotice(result.reason, 'info');
        }
        if (this.isOpen) this.renderModal();
      }),
      pvpSocketService.on('pvp:battle_start', (payload) => {
        this.clearIncomingInvite();
        this.currentRoom = null;
        this.close(false);
        this.callbacks.onBattleStart(payload);
      })
    );
  }

  private updateHudBadge(): void {
    const myId = this.callbacks.getCurrentPlayerId();
    const othersOnline = this.onlinePlayers.filter((p) => p.playerId !== myId).length;
    if (this.hudButtonEl) {
      this.hudButtonEl.classList.toggle('is-offline', this.connectionState !== 'connected');
    }
    if (this.hudBadgeEl) {
      this.hudBadgeEl.textContent =
        this.connectionState === 'connected' ? `${othersOnline} online` : 'Offline';
    }
  }

  private setNotice(text: string, tone: 'info' | 'error' | 'success'): void {
    this.statusNotice = { text, tone };
  }

  private showIncomingInvite(invite: PvpInviteReceivedPayload): void {
    this.activeInvite = invite;
    // Usa relógio local com base no timeoutMs para evitar desvio de fuso/relógio entre cliente e servidor
    this.activeInviteDeadline = Date.now() + Math.max(1000, invite.timeoutMs);
    this.inviteErrorText = null;
    this.inviteBusy = false;
    this.inviteToast.hidden = false;
    this.renderInviteToast();

    if (this.inviteTickTimer !== null) window.clearInterval(this.inviteTickTimer);
    this.inviteTickTimer = window.setInterval(() => {
      if (!this.activeInvite) {
        this.clearIncomingInvite();
        return;
      }
      const remaining = this.activeInviteDeadline - Date.now();
      if (remaining <= 0) {
        this.clearIncomingInvite();
        return;
      }
      this.updateInviteTimerVisual(remaining, this.activeInvite.timeoutMs);
    }, 100);
  }

  private clearIncomingInvite(): void {
    this.activeInvite = null;
    this.activeInviteDeadline = 0;
    this.inviteErrorText = null;
    this.inviteBusy = false;
    this.inviteToast.hidden = true;
    this.inviteToast.innerHTML = '';
    if (this.inviteTickTimer !== null) {
      window.clearInterval(this.inviteTickTimer);
      this.inviteTickTimer = null;
    }
  }

  private updateInviteTimerVisual(remainingMs: number, timeoutMs: number): void {
    const secs = Math.max(0, Math.ceil(remainingMs / 1000));
    const pct = Math.max(0, Math.min(100, (remainingMs / Math.max(1, timeoutMs)) * 100));
    const timerEl = this.inviteToast.querySelector<HTMLElement>('[data-invite-timer]');
    const fillEl = this.inviteToast.querySelector<HTMLElement>('[data-invite-fill]');
    if (timerEl) timerEl.textContent = `${secs}s`;
    if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
  }

  private renderInviteToast(): void {
    const inv = this.activeInvite;
    if (!inv) return;
    const remaining = Math.max(0, this.activeInviteDeadline - Date.now());
    const secs = Math.ceil(remaining / 1000);
    const pct = Math.max(0, Math.min(100, (remaining / Math.max(1, inv.timeoutMs)) * 100));
    const errorHtml = this.inviteErrorText
      ? `<p class="pvp-invite-error">${esc(this.inviteErrorText)}</p>`
      : '';

    this.inviteToast.innerHTML = `
      <div class="pvp-invite-toast-body">
        <div class="pvp-invite-toast-top">
          <span class="pvp-invite-kicker">⚔ Desafio PvP</span>
          <span class="pvp-invite-timer" data-invite-timer>${secs}s</span>
        </div>
        <p class="pvp-invite-copy">
          <strong>${esc(inv.fromUsername)}</strong> desafiou você para uma batalha!
        </p>
        ${errorHtml}
        <div class="pvp-invite-actions">
          <button type="button" class="pvp-btn pvp-btn--primary pvp-btn--sm" data-invite-action="accept" ${this.inviteBusy ? 'disabled' : ''}>
            Aceitar
          </button>
          <button type="button" class="pvp-btn pvp-btn--danger pvp-btn--sm" data-invite-action="decline" ${this.inviteBusy ? 'disabled' : ''}>
            Recusar
          </button>
        </div>
      </div>
      <div class="pvp-invite-progress-track">
        <div class="pvp-invite-progress-fill" data-invite-fill style="width:${pct.toFixed(1)}%"></div>
      </div>
    `;
  }

  private handleInviteClick = (event: MouseEvent): void => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-invite-action]');
    if (!btn || !this.activeInvite || this.inviteBusy) return;
    const action = btn.dataset.inviteAction;
    if (action !== 'accept' && action !== 'decline') return;

    if (action === 'accept') {
      const check = this.callbacks.canStartPvpBattle();
      if (!check.ok) {
        const reason = check.reason ?? 'Não é possível aceitar batalha agora.';
        if (document.body.classList.contains('in-battle')) {
          this.inviteErrorText = reason;
          this.renderInviteToast();
        } else {
          this.setNotice(reason, 'error');
          this.open('players', true);
        }
        return;
      }
    }

    const inviteId = this.activeInvite.inviteId;
    this.inviteBusy = true;
    this.renderInviteToast();

    void pvpSocketService.respondInvite(inviteId, action === 'accept').then((res) => {
      if (!res.ok) {
        this.setNotice(res.error, 'error');
        if (this.isOpen) this.renderModal();
      }
      this.clearIncomingInvite();
    });
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(false);
    }
  };

  private handleModalInput = (event: Event): void => {
    const target = event.target as HTMLInputElement | null;
    if (target && target.matches('[data-pvp-code-input]')) {
      const clean = target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      this.joinCodeInput = clean;
      if (target.value !== clean) target.value = clean;
    }
  };

  private handleModalSubmit = (event: SubmitEvent): void => {
    const form = (event.target as HTMLElement | null)?.closest<HTMLFormElement>('[data-pvp-join-form]');
    if (!form) return;
    event.preventDefault();
    void this.submitJoinRoom();
  };

  private handleModalClick = (event: MouseEvent): void => {
    if (event.target === this.modalBackdrop) {
      this.close(false);
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const closeBtn = target.closest<HTMLElement>('[data-pvp-close]');
    if (closeBtn) {
      this.close(false);
      return;
    }

    const tabBtn = target.closest<HTMLButtonElement>('[data-pvp-tab]');
    if (tabBtn) {
      const tab = tabBtn.dataset.pvpTab;
      if (tab === 'rooms' || tab === 'players') {
        this.activeTab = tab;
        if (tab === 'players') pvpSocketService.requestPresence();
        this.renderModal();
      }
      return;
    }

    const themeBtn = target.closest<HTMLButtonElement>('[data-pvp-theme]');
    if (themeBtn) {
      const value = themeBtn.dataset.pvpTheme;
      if (value === 'RANDOM' || value === 'GRASS' || value === 'ROUTE' || value === 'CAVE') {
        this.selectedTheme = value;
        this.renderModal();
      }
      return;
    }

    const actionBtn = target.closest<HTMLButtonElement>('[data-pvp-action]');
    if (!actionBtn || this.busy) return;
    const action = actionBtn.dataset.pvpAction;

    if (action === 'create-room') {
      void this.handleCreateRoom();
    } else if (action === 'copy-code') {
      void this.handleCopyRoomCode();
    } else if (action === 'leave-room') {
      void this.handleLeaveRoom();
    } else if (action === 'challenge-player') {
      const targetId = Number(actionBtn.dataset.playerId);
      const targetName = actionBtn.dataset.playerName || 'Jogador';
      if (Number.isInteger(targetId) && targetId > 0) {
        void this.handleSendInvite(targetId, targetName);
      }
    }
  };

  private async handleCreateRoom(): Promise<void> {
    const check = this.callbacks.canStartPvpBattle();
    if (!check.ok) {
      this.setNotice(check.reason ?? 'Não é possível criar uma sala agora.', 'error');
      this.renderModal();
      return;
    }

    this.busy = true;
    this.statusNotice = null;
    this.renderModal();

    const theme = this.selectedTheme === 'RANDOM' ? undefined : this.selectedTheme;
    const res = await pvpSocketService.createRoom(theme);
    this.busy = false;
    if (!res.ok) {
      this.setNotice(res.error, 'error');
    } else {
      this.currentRoom = res.room;
      this.setNotice(`Sala ${res.room.code} criada! Compartilhe o código com seu oponente.`, 'success');
    }
    this.renderModal();
  }

  private async submitJoinRoom(): Promise<void> {
    const check = this.callbacks.canStartPvpBattle();
    if (!check.ok) {
      this.setNotice(check.reason ?? 'Não é possível entrar em uma sala agora.', 'error');
      this.renderModal();
      return;
    }

    const code = this.joinCodeInput.trim().toUpperCase();
    if (code.length !== 6) {
      this.setNotice('Digite o código de 6 caracteres da sala.', 'error');
      this.renderModal();
      return;
    }

    this.busy = true;
    this.statusNotice = null;
    this.renderModal();

    const res = await pvpSocketService.joinRoom(code);
    this.busy = false;
    if (!res.ok) {
      this.setNotice(res.error, 'error');
    } else {
      this.currentRoom = res.room;
      this.setNotice(`Conectado à sala ${res.room.code}! Preparando batalha...`, 'success');
    }
    this.renderModal();
  }

  private async handleLeaveRoom(): Promise<void> {
    this.busy = true;
    this.renderModal();
    await pvpSocketService.leaveRoom();
    this.busy = false;
    this.currentRoom = null;
    this.setNotice('Você saiu da sala.', 'info');
    this.renderModal();
  }

  private async handleCopyRoomCode(): Promise<void> {
    if (!this.currentRoom) return;
    try {
      await navigator.clipboard.writeText(this.currentRoom.code);
      this.copiedFeedback = true;
      this.renderModal();
      if (this.copiedTimer !== null) window.clearTimeout(this.copiedTimer);
      this.copiedTimer = window.setTimeout(() => {
        this.copiedFeedback = false;
        if (this.isOpen) this.renderModal();
      }, 1800);
    } catch {
      this.setNotice(`Código da sala: ${this.currentRoom.code}`, 'info');
      this.renderModal();
    }
  }

  private async handleSendInvite(targetPlayerId: number, targetName: string): Promise<void> {
    const check = this.callbacks.canStartPvpBattle();
    if (!check.ok) {
      this.setNotice(check.reason ?? 'Não é possível desafiar agora.', 'error');
      this.renderModal();
      return;
    }

    this.busy = true;
    this.renderModal();
    const res = await pvpSocketService.sendInvite(targetPlayerId);
    this.busy = false;
    if (!res.ok) {
      this.setNotice(res.error, 'error');
    } else {
      this.setNotice(`Desafio enviado para ${targetName}! Aguardando resposta (15s)...`, 'success');
    }
    this.renderModal();
  }

  private renderRoomsSection(): string {
    if (this.currentRoom) {
      const room = this.currentRoom;
      const isReady = room.status !== 'waiting';
      return `
        <div class="pvp-card">
          <h3 class="pvp-card-title">Sua Sala Privada</h3>
          <div class="pvp-room-code-box">
            <span class="pvp-room-code-value">${esc(room.code)}</span>
            <button type="button" class="pvp-btn pvp-btn--accent pvp-btn--sm" data-pvp-action="copy-code">
              ${this.copiedFeedback ? 'Copiado ✓' : 'Copiar'}
            </button>
          </div>
          <div class="pvp-waiting-row">
            <span class="pvp-pulse-dot" aria-hidden="true"></span>
            <span>${isReady ? 'Oponente conectado! Iniciando arena 2D...' : 'Aguardando oponente entrar com o código...'}</span>
          </div>
          <div>
            <button type="button" class="pvp-btn pvp-btn--danger pvp-btn--sm" data-pvp-action="leave-room" ${this.busy || isReady ? 'disabled' : ''}>
              Cancelar Sala
            </button>
          </div>
        </div>
      `;
    }

    const themeButtons: Array<{ id: PvpArenaTheme | 'RANDOM'; label: string }> = [
      { id: 'RANDOM', label: 'Aleatória' },
      { id: 'GRASS', label: 'Floresta' },
      { id: 'ROUTE', label: 'Trilha' },
      { id: 'CAVE', label: 'Caverna' },
    ];

    return `
      <div class="pvp-card">
        <h3 class="pvp-card-title">Criar Sala Privada</h3>
        <p class="pvp-card-desc">Gere um código de 6 caracteres para chamar um amigo direto para a arena 2D.</p>
        <div class="pvp-theme-row">
          <span class="pvp-theme-label">Arena:</span>
          ${themeButtons
            .map(
              (t) =>
                `<button type="button" class="pvp-theme-chip ${this.selectedTheme === t.id ? 'is-selected' : ''}" data-pvp-theme="${t.id}">${t.label}</button>`
            )
            .join('')}
        </div>
        <button type="button" class="pvp-btn pvp-btn--primary" data-pvp-action="create-room" ${this.busy || this.connectionState !== 'connected' ? 'disabled' : ''}>
          Criar Sala
        </button>
      </div>

      <div class="pvp-card">
        <h3 class="pvp-card-title">Entrar com Código</h3>
        <p class="pvp-card-desc">Recebeu um código de sala? Digite abaixo para entrar na batalha.</p>
        <form class="pvp-join-form" data-pvp-join-form>
          <input
            type="text"
            class="pvp-code-input"
            data-pvp-code-input
            maxlength="6"
            autocomplete="off"
            spellcheck="false"
            placeholder="EX: A7X9K2"
            value="${esc(this.joinCodeInput)}"
            ${this.busy ? 'disabled' : ''}
          />
          <button type="submit" class="pvp-btn pvp-btn--accent" ${this.busy || this.connectionState !== 'connected' ? 'disabled' : ''}>
            Entrar
          </button>
        </form>
      </div>
    `;
  }

  private renderOnlinePlayersSection(): string {
    const myId = this.callbacks.getCurrentPlayerId();
    const others = this.onlinePlayers.filter((p) => p.playerId !== myId);

    if (others.length === 0) {
      return `
        <div class="pvp-empty-state">
          Nenhum outro treinador conectado no momento.<br />
          Você também pode abrir a aba <strong>Salas</strong> e criar um código privado.
        </div>
      `;
    }

    const statusLabel: Record<PvpOnlinePlayer['status'], string> = {
      idle: 'Disponível',
      in_lobby: 'No Lobby',
      in_battle: 'Em Batalha',
    };

    const rowsHtml = others
      .map((player) => {
        const canChallenge =
          player.status === 'idle' &&
          !this.currentRoom &&
          !this.busy &&
          this.connectionState === 'connected';
        return `
          <div class="pvp-player-row">
            <div class="pvp-player-meta">
              <span class="pvp-player-name">${esc(player.username)}</span>
              <span class="pvp-player-status is-${player.status}">${statusLabel[player.status]}</span>
            </div>
            <button
              type="button"
              class="pvp-btn pvp-btn--primary pvp-btn--sm"
              data-pvp-action="challenge-player"
              data-player-id="${player.playerId}"
              data-player-name="${esc(player.username)}"
              ${canChallenge ? '' : 'disabled'}
            >
              Desafiar
            </button>
          </div>
        `;
      })
      .join('');

    return `<div class="pvp-player-list">${rowsHtml}</div>`;
  }

  private renderModal(): void {
    const myId = this.callbacks.getCurrentPlayerId();
    const onlineCount = this.onlinePlayers.filter((p) => p.playerId !== myId).length;
    const connText =
      this.connectionState === 'connected'
        ? 'Online'
        : this.connectionState === 'connecting'
        ? 'Conectando...'
        : 'Desconectado';

    const noticeHtml = this.statusNotice
      ? `<div class="pvp-status-banner is-${this.statusNotice.tone}">${esc(this.statusNotice.text)}</div>`
      : '';

    this.modalBackdrop.innerHTML = `
      <section class="pvp-modal">
        <header class="pvp-modal-header">
          <div class="pvp-modal-title-group">
            <span class="pvp-modal-kicker">Arena 2D em Tempo Real</span>
            <h2 class="pvp-modal-title">Batalha PvP</h2>
          </div>
          <div class="pvp-modal-header-right">
            <span class="pvp-conn-pill is-${this.connectionState}">${connText}</span>
            <button type="button" class="pvp-close-btn" data-pvp-close aria-label="Fechar janela PvP">×</button>
          </div>
        </header>

        <nav class="pvp-tabs" role="tablist" aria-label="Opções de Batalha PvP">
          <button type="button" role="tab" class="pvp-tab-btn ${this.activeTab === 'rooms' ? 'is-active' : ''}" data-pvp-tab="rooms" aria-selected="${this.activeTab === 'rooms'}">
            Salas
          </button>
          <button type="button" role="tab" class="pvp-tab-btn ${this.activeTab === 'players' ? 'is-active' : ''}" data-pvp-tab="players" aria-selected="${this.activeTab === 'players'}">
            Jogadores Online <span class="pvp-tab-count">${onlineCount}</span>
          </button>
        </nav>

        <div class="pvp-modal-body">
          ${noticeHtml}
          ${this.activeTab === 'rooms' ? this.renderRoomsSection() : this.renderOnlinePlayersSection()}
        </div>
      </section>
    `;
  }
}
