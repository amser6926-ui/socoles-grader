import { query } from '@/lib/db';
import { displayName, type RosterImportRow } from '@/lib/rosterImport';
import type { RosterEntry } from '@/lib/types';

const returning = `id, name, email, status, evaluator, last_name as "lastName", first_name as "firstName", patronymic, personal_number as "personalNumber", group_number as "groupNumber"`;

/** Upsert one student inside the current instructor/course context. Does not touch the password. */
export async function upsertRosterStudent(row: RosterImportRow): Promise<RosterEntry> {
    const name = displayName(row);
    const existing = await query<{ id: string; status: string }>(
        `SELECT id, status FROM roster
          WHERE personal_number=$1
            AND owner_id = current_setting('app.current_instructor')::uuid
            AND course_id = current_setting('app.current_course', true)::uuid
          LIMIT 1`,
        [row.personalNumber]
    );
    if (existing.rows[0]) {
        const nextStatus = existing.rows[0].status === 'Removed' ? 'Pending' : existing.rows[0].status;
        const { rows } = await query<RosterEntry>(
            `UPDATE roster
                SET last_name=$2, first_name=$3, patronymic=$4, group_number=$5, name=$6, status=$7
              WHERE id=$1
              RETURNING ${returning}`,
            [existing.rows[0].id, row.lastName, row.firstName, row.patronymic, row.groupNumber, name, nextStatus]
        );
        return rows[0];
    }
    const { rows } = await query<RosterEntry>(
        `INSERT INTO roster (name, email, status, last_name, first_name, patronymic, personal_number, group_number, owner_id, course_id)
         VALUES ($1, NULL, 'Pending', $2, $3, $4, $5, $6, current_setting('app.current_instructor')::uuid, current_setting('app.current_course', true)::uuid)
         RETURNING ${returning}`,
        [name, row.lastName, row.firstName, row.patronymic, row.personalNumber, row.groupNumber]
    );
    return rows[0];
}
