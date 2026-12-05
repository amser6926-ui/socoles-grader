import { query } from '@/lib/db';
import { awardedPoints } from '@/lib/attemptPoints';

/** Finish in-progress tests whose clock has run out. Missing and failed answers score 0. Must run inside course context. */
export async function closeExpiredTests(): Promise<void> {
    await query(`UPDATE submissions SET started_at = now()
        WHERE status = 'In Progress' AND started_at IS NULL
          AND owner_id = current_setting('app.current_instructor')::uuid
          AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid`);
    const { rows } = await query<{ id: string; attemptsAllowed: number }>(
        `SELECT s.id, COALESCE(a.attempts_allowed, 1) as "attemptsAllowed"
           FROM submissions s
           JOIN assignments a ON a.id = s.assignment_id
          WHERE s.status = 'In Progress'
            AND s.started_at IS NOT NULL
            AND s.owner_id = current_setting('app.current_instructor')::uuid
            AND s.course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
            AND COALESCE(a.mode, 'control') <> 'practice'
            AND s.started_at + (GREATEST(COALESCE(a.time_limit_minutes, 10), 1) || ' minutes')::interval <= now()
          LIMIT 40`
    );
    for (const row of rows) {
        const { rows: answers } = await query<{ id: string; grade: number | null; maxPoints: number; attempt: number }>(
            `SELECT qs.id, qs.grade::float8 as grade,
                    COALESCE(aq.points_override, q.max_points) as "maxPoints",
                    COALESCE(qs.attempt, 1) as attempt
               FROM question_submissions qs
               JOIN submissions s ON s.id = qs.submission_id
               JOIN questions q ON q.id = qs.question_id
               LEFT JOIN assignment_questions aq ON aq.assignment_id = s.assignment_id AND aq.question_id = qs.question_id
              WHERE qs.submission_id = $1
                AND qs.owner_id = current_setting('app.current_instructor')::uuid`,
            [row.id]
        );
        let total = 0;
        for (const answer of answers) {
            const fraction = answer.grade == null || !Number.isFinite(answer.grade) ? 0 : answer.grade;
            total += awardedPoints(fraction, answer.maxPoints, row.attemptsAllowed, answer.attempt || 1);
            if (answer.grade == null) {
                await query(`UPDATE question_submissions SET grade=0, status='Auto-graded' WHERE id=$1`, [answer.id]);
            } else {
                await query(`UPDATE question_submissions SET status='Auto-graded' WHERE id=$1`, [answer.id]);
            }
        }
        await query(
            `UPDATE submissions SET grade=$2, status='Auto-graded' WHERE id=$1 AND status = 'In Progress'`,
            [row.id, total]
        );
    }
}
