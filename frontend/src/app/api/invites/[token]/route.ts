import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query } from '@/lib/db';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    try {
        await ensureInit();
        const { token } = await params;
        const { rows } = await query<{
            name: string; expires_at: string | null; used_at: string | null; owner_id: string | null;
            personalNumber: string | null; lastName: string | null; firstName: string | null; patronymic: string | null; groupNumber: string | null; courseName: string | null;
        }>(
            `SELECT i.name, i.expires_at, i.used_at, i.owner_id,
                    COALESCE(r.personal_number, i.personal_number) as "personalNumber",
                    r.last_name as "lastName", r.first_name as "firstName", r.patronymic, r.group_number as "groupNumber",
                    c.name as "courseName"
               FROM invites i
               LEFT JOIN roster r ON r.id = i.roster_id
               LEFT JOIN courses c ON c.id = COALESCE(i.course_id, r.course_id)
              WHERE i.token=$1 LIMIT 1`,
            [String(token)]
        );
        if (!rows.length) return NextResponse.json({ error: 'not found' }, { status: 404 });
        const row = rows[0];
        let courseName: string | null = row.courseName;
        if (!courseName && row.owner_id) {
            try {
                const settingsRes = await query<{ course_name: string }>(
                    `SELECT course_name FROM instructor_settings WHERE instructor_id=$1 LIMIT 1`,
                    [row.owner_id]
                );
                if (settingsRes.rows.length && settingsRes.rows[0].course_name && settingsRes.rows[0].course_name.trim()) {
                    courseName = settingsRes.rows[0].course_name.trim();
                }
            } catch { /* ignore */ }
        }
        return NextResponse.json({
            name: row.name,
            personalNumber: row.personalNumber,
            lastName: row.lastName,
            firstName: row.firstName,
            patronymic: row.patronymic,
            groupNumber: row.groupNumber,
            expires_at: row.expires_at,
            used_at: row.used_at,
            courseName,
        });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
