import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query } from '@/lib/db';
import bcrypt from 'bcryptjs';
import { signStudentJwt } from '@/lib/auth';
import { displayName, normalizePersonalNumber } from '@/lib/rosterImport';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

interface LoginRow {
    rosterId: string;
    ownerId: string;
    courseId: string | null;
    name: string;
    email: string | null;
    personalNumber: string | null;
    lastName: string | null;
    firstName: string | null;
    patronymic: string | null;
    groupNumber: string | null;
    courseName: string | null;
}

function publicStudent(row: LoginRow) {
    const name = displayName(row) || row.name;
    return {
        id: row.rosterId,
        instructorId: row.ownerId,
        courseId: row.courseId,
        name,
        personalNumber: row.personalNumber,
        lastName: row.lastName,
        firstName: row.firstName,
        patronymic: row.patronymic,
        groupNumber: row.groupNumber,
        courseName: row.courseName,
    };
}

// POST { personalNumber, password, instructorId? }
export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const body = await req.json().catch(() => ({}));
        const { personalNumber, password, instructorId } = body || {};
        const key = normalizePersonalNumber(String(personalNumber || ''));
        if (!key || !password) return NextResponse.json({ error: 'personal number & password required' }, { status: 400 });
        const { rows } = await query<LoginRow>(
            `SELECT r.id as "rosterId", r.owner_id as "ownerId", r.course_id as "courseId", r.name, r.email,
                    r.personal_number as "personalNumber", r.last_name as "lastName", r.first_name as "firstName",
                    r.patronymic, r.group_number as "groupNumber", c.name as "courseName"
               FROM roster r
               LEFT JOIN courses c ON c.id = r.course_id
              WHERE r.personal_number=$1 AND r.status='Active'
              ORDER BY r.created_at DESC`,
            [key]
        );
        if (!rows.length) return NextResponse.json({ error: 'account not found' }, { status: 404 });
        const matches: LoginRow[] = [];
        for (const row of rows) {
            if (instructorId && row.ownerId !== instructorId) continue;
            const sec = await query<{ password: string }>(`SELECT password FROM student_secrets WHERE roster_id=$1`, [row.rosterId]);
            if (!sec.rows.length) continue;
            const ok = await bcrypt.compare(String(password), sec.rows[0].password);
            if (ok) matches.push(row);
        }
        if (!matches.length) return NextResponse.json({ error: 'invalid credentials' }, { status: 401 });
        if (!instructorId && matches.length > 1) {
            return NextResponse.json({
                error: 'multiple accounts',
                choices: matches.map((row) => ({ instructorId: row.ownerId, courseId: row.courseId, courseName: row.courseName })),
            }, { status: 400 });
        }
        const row = matches[0];
        const student = publicStudent(row);
        const token = signStudentJwt({
            rosterId: row.rosterId,
            instructorId: row.ownerId,
            courseId: row.courseId || undefined,
            email: row.personalNumber || row.email || student.name,
            personalNumber: row.personalNumber || undefined,
            name: student.name,
        }, { expiresInSec: 60 * 60 * 24 * 7 });
        return NextResponse.json({ token, student });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
