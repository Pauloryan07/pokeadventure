export type PresenceDirection = 'down' | 'up' | 'left' | 'right';

export type OnlineTrainer = {
  trainerId: number;
  trainerName: string;
  character: string;
  location: string;
  x: number;
  y: number;
  direction: PresenceDirection;
};

type PresenceEntry = OnlineTrainer & { lastSeenAt: number };

const PRESENCE_TTL_MS = 20_000;
const presenceByTrainer = new Map<number, PresenceEntry>();

function pruneStalePresence(now: number) {
  for (const [trainerId, presence] of presenceByTrainer) {
    if (now - presence.lastSeenAt > PRESENCE_TTL_MS) presenceByTrainer.delete(trainerId);
  }
}

export const multiplayerPresenceService = {
  publish(presence: OnlineTrainer): OnlineTrainer[] {
    const now = Date.now();
    pruneStalePresence(now);
    presenceByTrainer.set(presence.trainerId, { ...presence, lastSeenAt: now });
    return [...presenceByTrainer.values()]
      .filter((online) => online.trainerId !== presence.trainerId && online.location === presence.location)
      .map(({ lastSeenAt: _lastSeenAt, ...online }) => online);
  },

  remove(trainerId: number) {
    presenceByTrainer.delete(trainerId);
  },
};
