import { query } from '@/lib/db';
import type { JwtPayload } from '@/lib/auth';
import { displayName } from '@/lib/rosterImport';
import { identityKeys, type IdentityParts } from '@/lib/studentIdentity';

export interface RosterIdentity extends IdentityParts {
    id: string;
    name: string;
    email: string | null;
    personalNumber: string | null;
    lastName: string | null;
    firstName: string | null;
    patronymic: string | null;
    groupNumber: string | null;
    status: string;
    evaluator: boolean;
    keys: string[];
    canonical: string;
}

export async function loadRosterIdentity(rosterId: string): Promise<RosterIdentity | null> {
    const { rows } = await query<Omit<RosterIdentity, 'keys' | 'canonical'>>(
        `SELECT id, name, email, status, evaluator,
                last_name as "lastName", first_name as "firstName", patronymic,
                personal_number as "personalNumber", group_number as "groupNumber"
           FROM roster
          WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
          LIMIT 1`,
        [rosterId]
    );
    const row = rows[0];
    if (!row) return null;
    const name = displayName(row) || row.name || '';
    const canonical = (row.personalNumber || row.email || row.name || name).trim();
    const keys = identityKeys({
        id: row.id,
        email: row.email,
        name: row.name,
        personalNumber: row.personalNumber,
    });
    if (name && !keys.includes(name)) keys.push(name);
    return { ...row, name: name || row.name, canonical, keys };
}

/** Active students only. A removed or pending roster row gets no keys. */
export async function activeStudentIdentity(payload: JwtPayload): Promise<RosterIdentity | null> {
    if (payload.role !== 'student') return null;
    const row = await loadRosterIdentity(payload.sub);
    if (!row || row.status !== 'Active') return null;
    return row;
}
