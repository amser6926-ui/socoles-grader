import { randomUUID } from 'crypto';
import { query } from '@/lib/db';

export interface IssuedInvite {
    id: string;
    rosterId: string;
    token: string;
    email: string | null;
    personalNumber: string | null;
    name: string;
    expiresAt: string | null;
    usedAt: string | null;
}

function newToken() {
    return randomUUID().replace(/-/g, '') + Math.random().toString(36).slice(2, 10);
}

/** Must run inside the instructor or course context. Does not send mail. */
export async function issueStudentInvite(rosterId: string, opts?: { reset?: boolean; expiresDays?: number }): Promise<IssuedInvite> {
    const found = await query<{ id: string; status: string; name: string; personalNumber: string | null; email: string | null }>(
        `SELECT id, status, name, personal_number as "personalNumber", email
           FROM roster
          WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid`,
        [rosterId]
    );
    const row = found.rows[0];
    if (!row) throw new Error('Roster entry not found');
    if (row.status === 'Removed') throw new Error('student removed');
    if (!opts?.reset && row.status !== 'Pending') throw new Error('Invite can only be created for Pending students');
    const personalNumber = row.personalNumber || null;
    const contact = personalNumber || row.email || '';
    if (!contact) throw new Error('personal number required');
    if (opts?.reset) {
        await query(
            `UPDATE invites SET used_at=now()
              WHERE roster_id=$1 AND used_at IS NULL
                AND owner_id = current_setting('app.current_instructor')::uuid`,
            [rosterId]
        );
    }
    const days = opts?.expiresDays && opts.expiresDays > 0 ? opts.expiresDays : 14;
    const inserted = await query<IssuedInvite>(
        `INSERT INTO invites (owner_id, roster_id, token, email, personal_number, name, expires_at)
         VALUES (current_setting('app.current_instructor')::uuid, $1, $2, $3, $4, $5, now() + ($6 || ' days')::interval)
         RETURNING id, roster_id as "rosterId", token, email, personal_number as "personalNumber", name, expires_at as "expiresAt", used_at as "usedAt"`,
        [rosterId, newToken(), personalNumber ? null : row.email, personalNumber, row.name, String(days)]
    );
    if (row.status === 'Pending') {
        await query(
            `UPDATE roster SET status='Invited' WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid`,
            [rosterId]
        );
    }
    return inserted.rows[0];
}

export async function ensureStudentInvite(rosterId: string): Promise<IssuedInvite> {
    const existing = await query<IssuedInvite>(
        `SELECT id, roster_id as "rosterId", token, email, personal_number as "personalNumber", name, expires_at as "expiresAt", used_at as "usedAt"
           FROM invites
          WHERE roster_id=$1 AND used_at IS NULL
            AND owner_id = current_setting('app.current_instructor')::uuid
            AND (expires_at IS NULL OR expires_at > now())
          ORDER BY created_at DESC
          LIMIT 1`,
        [rosterId]
    );
    if (existing.rows[0]) return existing.rows[0];
    return issueStudentInvite(rosterId, { reset: true });
}
