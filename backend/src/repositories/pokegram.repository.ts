import { execute, queryAll, queryOne } from '../config/database.js';

export type PokegramGroupRow = {
  id: number;
  name: string;
  ownerTrainerId: number;
  role: 'OWNER' | 'MEMBER';
  memberCount: number;
};

export type PokegramMemberRow = {
  trainerId: number;
  trainerName: string;
  role: 'OWNER' | 'MEMBER';
};

export type PokegramMessageRow = {
  id: number;
  channelType: 'GLOBAL' | 'GROUP';
  groupId: number | null;
  senderTrainerId: number;
  senderName: string;
  message: string;
  createdAt: string;
};

export class PokegramRepository {
  async listGroups(trainerId: number): Promise<PokegramGroupRow[]> {
    const rows = await queryAll<{
      id: number; name: string; owner_trainer_id: number; role: 'OWNER' | 'MEMBER'; member_count: number;
    }>(
      `SELECT g.id, g.name, g.owner_trainer_id, gm.role,
              (SELECT COUNT(*) FROM pokegram_group_members members WHERE members.group_id = g.id) AS member_count
       FROM pokegram_groups g
       JOIN pokegram_group_members gm ON gm.group_id = g.id
       WHERE gm.trainer_id = ?
       ORDER BY LOWER(g.name), g.id`,
      [trainerId]
    );
    return rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      ownerTrainerId: Number(row.owner_trainer_id),
      role: row.role,
      memberCount: Number(row.member_count),
    }));
  }

  async listMembers(groupId: number): Promise<PokegramMemberRow[]> {
    const rows = await queryAll<{
      trainer_id: number; trainer_name: string; role: 'OWNER' | 'MEMBER';
    }>(
      `SELECT gm.trainer_id, a.trainer_name, gm.role
       FROM pokegram_group_members gm
       JOIN game_accounts a ON a.trainer_id = gm.trainer_id
       WHERE gm.group_id = ?
       ORDER BY CASE WHEN gm.role = 'OWNER' THEN 0 ELSE 1 END, LOWER(a.trainer_name), gm.trainer_id`,
      [groupId]
    );
    return rows.map((row) => ({
      trainerId: Number(row.trainer_id),
      trainerName: row.trainer_name,
      role: row.role,
    }));
  }

  async createGroup(ownerTrainerId: number, name: string): Promise<number> {
    const result = await execute(
      'INSERT INTO pokegram_groups (owner_trainer_id, name) VALUES (?, ?)',
      [ownerTrainerId, name]
    );
    await execute(
      `INSERT INTO pokegram_group_members (group_id, trainer_id, role)
       VALUES (?, ?, 'OWNER') ON CONFLICT (group_id, trainer_id) DO NOTHING`,
      [result.insertId, ownerTrainerId]
    );
    return result.insertId;
  }

  async deleteGroup(groupId: number): Promise<boolean> {
    const result = await execute('DELETE FROM pokegram_groups WHERE id = ?', [groupId]);
    return result.changes > 0;
  }

  isMember(groupId: number, trainerId: number): Promise<{ role: 'OWNER' | 'MEMBER' } | null> {
    return queryOne<{ role: 'OWNER' | 'MEMBER' }>(
      'SELECT role FROM pokegram_group_members WHERE group_id = ? AND trainer_id = ?',
      [groupId, trainerId]
    );
  }

  findTrainer(trainerId: number): Promise<{ trainer_id: number; trainer_name: string | null } | null> {
    return queryOne<{ trainer_id: number; trainer_name: string | null }>(
      'SELECT trainer_id, trainer_name FROM game_accounts WHERE trainer_id = ?',
      [trainerId]
    );
  }

  async createInvite(groupId: number, inviterTrainerId: number, inviteeTrainerId: number): Promise<number> {
    const result = await execute(
      `INSERT INTO pokegram_group_invites (group_id, inviter_trainer_id, invitee_trainer_id)
       VALUES (?, ?, ?)`,
      [groupId, inviterTrainerId, inviteeTrainerId]
    );
    return result.insertId;
  }

  findPendingInvite(groupId: number, inviteeTrainerId: number): Promise<{ id: number } | null> {
    return queryOne(
      `SELECT id FROM pokegram_group_invites
       WHERE group_id = ? AND invitee_trainer_id = ? AND status = 'PENDING'
       ORDER BY id DESC LIMIT 1`,
      [groupId, inviteeTrainerId]
    );
  }

  async listPendingInvites(trainerId: number) {
    const rows = await queryAll<{
      id: number; group_id: number; group_name: string; inviter_trainer_id: number; inviter_name: string; created_at: string;
    }>(
      `SELECT i.id, i.group_id, g.name AS group_name,
              i.inviter_trainer_id, a.trainer_name AS inviter_name, i.created_at
       FROM pokegram_group_invites i
       JOIN pokegram_groups g ON g.id = i.group_id
       JOIN game_accounts a ON a.trainer_id = i.inviter_trainer_id
       WHERE i.invitee_trainer_id = ? AND i.status = 'PENDING'
       ORDER BY i.id DESC LIMIT 50`,
      [trainerId]
    );
    return rows.map((row) => ({
      id: Number(row.id), groupId: Number(row.group_id), groupName: row.group_name,
      inviterTrainerId: Number(row.inviter_trainer_id), inviterName: row.inviter_name, createdAt: row.created_at,
    }));
  }

  async respondInvite(inviteId: number, trainerId: number, accept: boolean): Promise<number | null> {
    const invite = await queryOne<{ group_id: number }>(
      `SELECT group_id FROM pokegram_group_invites
       WHERE id = ? AND invitee_trainer_id = ? AND status = 'PENDING'`,
      [inviteId, trainerId]
    );
    if (!invite) return null;
    const updated = await execute(
      `UPDATE pokegram_group_invites
       SET status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND invitee_trainer_id = ? AND status = 'PENDING'`,
      [accept ? 'ACCEPTED' : 'DECLINED', inviteId, trainerId]
    );
    if (!updated.changes) return null;
    if (accept) {
      await execute(
        `INSERT INTO pokegram_group_members (group_id, trainer_id, role)
         VALUES (?, ?, 'MEMBER') ON CONFLICT (group_id, trainer_id) DO NOTHING`,
        [invite.group_id, trainerId]
      );
    }
    return Number(invite.group_id);
  }

  async insertMessage(channelType: 'GLOBAL' | 'GROUP', groupId: number | null, senderTrainerId: number, message: string) {
    const result = await execute(
      `INSERT INTO pokegram_messages (channel_type, group_id, sender_trainer_id, message)
       VALUES (?, ?, ?, ?)`,
      [channelType, groupId, senderTrainerId, message]
    );
    return result.insertId;
  }

  async listMessages(channelType: 'GLOBAL' | 'GROUP', afterId: number, groupId: number | null): Promise<PokegramMessageRow[]> {
    const rows = channelType === 'GLOBAL'
      ? await queryAll<{
          id: number; group_id: number | null; sender_trainer_id: number; sender_name: string; message: string; created_at: string;
        }>(
          `SELECT m.id, m.group_id, m.sender_trainer_id, a.trainer_name AS sender_name, m.message, m.created_at
           FROM pokegram_messages m
           JOIN game_accounts a ON a.trainer_id = m.sender_trainer_id
           WHERE m.channel_type = 'GLOBAL' AND m.id > ?
           ORDER BY m.id DESC LIMIT 60`,
          [afterId]
        )
      : await queryAll<{
          id: number; group_id: number | null; sender_trainer_id: number; sender_name: string; message: string; created_at: string;
        }>(
          `SELECT m.id, m.group_id, m.sender_trainer_id, a.trainer_name AS sender_name, m.message, m.created_at
           FROM pokegram_messages m
           JOIN game_accounts a ON a.trainer_id = m.sender_trainer_id
           WHERE m.channel_type = 'GROUP' AND m.group_id = ? AND m.id > ?
           ORDER BY m.id DESC LIMIT 60`,
          [groupId, afterId]
        );
    return rows.reverse().map((row) => ({
      id: Number(row.id), channelType, groupId: row.group_id === null ? null : Number(row.group_id),
      senderTrainerId: Number(row.sender_trainer_id), senderName: row.sender_name,
      message: row.message, createdAt: row.created_at,
    }));
  }

  async listChallenges(trainerId: number) {
    const rows = await queryAll<{
      id: number; group_id: number; group_name: string; challenger_trainer_id: number; challenger_name: string;
      challenged_trainer_id: number; challenged_name: string; status: 'PENDING' | 'ACCEPTED' | 'DECLINED'; created_at: string;
    }>(
      `SELECT c.id, c.group_id, g.name AS group_name,
              c.challenger_trainer_id, challenger.trainer_name AS challenger_name,
              c.challenged_trainer_id, challenged.trainer_name AS challenged_name,
              c.status, c.created_at
       FROM pokegram_challenges c
       JOIN pokegram_groups g ON g.id = c.group_id
       JOIN game_accounts challenger ON challenger.trainer_id = c.challenger_trainer_id
       JOIN game_accounts challenged ON challenged.trainer_id = c.challenged_trainer_id
       WHERE (c.challenger_trainer_id = ? OR c.challenged_trainer_id = ?)
         AND c.status IN ('PENDING', 'ACCEPTED')
       ORDER BY c.id DESC LIMIT 60`,
      [trainerId, trainerId]
    );
    return rows.map((row) => ({
      id: Number(row.id), groupId: Number(row.group_id), groupName: row.group_name,
      challengerTrainerId: Number(row.challenger_trainer_id), challengerName: row.challenger_name,
      challengedTrainerId: Number(row.challenged_trainer_id), challengedName: row.challenged_name,
      status: row.status, createdAt: row.created_at,
    }));
  }

  async createChallenge(groupId: number, challengerTrainerId: number, challengedTrainerId: number) {
    const result = await execute(
      `INSERT INTO pokegram_challenges (group_id, challenger_trainer_id, challenged_trainer_id)
       VALUES (?, ?, ?)`,
      [groupId, challengerTrainerId, challengedTrainerId]
    );
    return result.insertId;
  }

  findPendingChallenge(groupId: number, challengerTrainerId: number, challengedTrainerId: number) {
    return queryOne<{ id: number }>(
      `SELECT id FROM pokegram_challenges
       WHERE group_id = ? AND challenger_trainer_id = ? AND challenged_trainer_id = ? AND status = 'PENDING'
       ORDER BY id DESC LIMIT 1`,
      [groupId, challengerTrainerId, challengedTrainerId]
    );
  }

  async respondChallenge(challengeId: number, trainerId: number, accept: boolean): Promise<boolean> {
    const result = await execute(
      `UPDATE pokegram_challenges
       SET status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND challenged_trainer_id = ? AND status = 'PENDING'`,
      [accept ? 'ACCEPTED' : 'DECLINED', challengeId, trainerId]
    );
    return result.changes > 0;
  }
}

export const pokegramRepository = new PokegramRepository();
