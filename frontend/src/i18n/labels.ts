/**
 * Display labels for values that must stay unchanged in storage, URLs, and the grader protocol.
 * Unknown values (user-entered text, SQL, unseen codes) are returned as-is.
 */

const STATUS_LABELS: Record<string, string> = {
    'Submitted': 'Отправлено',
    'Auto-graded': 'Проверено автоматически',
    'Needs review': 'Нужна проверка',
    'In Progress': 'В процессе',
    'Pending': 'Ожидает',
    'Resolved': 'Решён',
    'Invited': 'Приглашён',
    'Active': 'Активен',
    'Dropped': 'Исключён',
    'Removed': 'Удалён',
    'Draft': 'Черновик',
    'Published': 'Опубликовано',
    'Manual': 'Вручную',
    'Graded': 'Оценено',
};

const DIFFICULTY_LABELS: Record<string, string> = {
    beginner: 'Начальный',
    intermediate: 'Средний',
    advanced: 'Продвинутый',
};

/** Grading-option values are parsed by numeric prefix. Labels only. */
const PROTOCOL_LABELS: Record<string, string> = {
    '0 Absent': '0 — не учитывается',
    '2 Levels': '2 уровня',
    '3 Levels': '3 уровня',
    '8 Levels': '8 уровней',
    '1 - Syntax, Semantics, Results': '1 — синтаксис, семантика, результат',
    '2 - Semantics, Syntax, Results': '2 — семантика, синтаксис, результат',
    '3 - Results, Semantics, Syntax': '3 — результат, семантика, синтаксис',
    '4 - Syntax, Results, Semantics': '4 — синтаксис, результат, семантика',
    '5 - Semantics, Results, Syntax': '5 — семантика, результат, синтаксис',
    '6 - Results, Syntax, Semantics': '6 — результат, синтаксис, семантика',
};

/** CSV column names are a file protocol. This map is for on-screen headers only. */
const CSV_HEADER_LABELS: Record<string, string> = {
    'Org Defined ID': 'ID в системе',
    'Student': 'Курсант',
    'Last Name': 'Фамилия',
    'First Name': 'Имя',
    'Student ID': 'ID курсанта',
    'Q #': '№ вопроса',
    'Attempt #': '№ попытки',
    'Answer': 'Ответ',
    'Score': 'Балл',
    'Out Of': 'Из',
    'Percent': 'Процент',
    'Percentage': 'Процент',
    'Feedback': 'Обратная связь',
    'feedback': 'Обратная связь',
};

const CLAUSE_LABELS: Record<string, string> = {
    'SELECT clause': 'конструкция SELECT',
    'FROM clause': 'конструкция FROM',
    'WHERE clause': 'конструкция WHERE',
    'GROUP BY clause': 'конструкция GROUP BY',
    'HAVING clause': 'конструкция HAVING',
    'ORDER BY clause': 'конструкция ORDER BY',
    'LIMIT/OFFSET clause': 'конструкция LIMIT/OFFSET',
    'LIMIT clause': 'конструкция LIMIT',
    'Privilege effect': 'права доступа',
};

const FEEDBACK_EXACT: Record<string, string> = {
    'Autograder unavailable or timed out.': 'Автопроверка недоступна или превышено время ожидания.',
    'Autograder request failed.': 'Не удалось запросить автопроверку.',
    'RESULTS: Correct! Well done.': 'РЕЗУЛЬТАТ: верно. Отличная работа.',
    'RESULTS: No model query was provided.': 'РЕЗУЛЬТАТ: эталонный запрос не задан.',
    'RESULTS: Not correct! Though, the correct results are contained within the query results,  they were not correctly filtered.': 'РЕЗУЛЬТАТ: неверно. Нужные строки есть в ответе, но они отфильтрованы неправильно.',
    'RESULTS: The output of the query is not correct.': 'РЕЗУЛЬТАТ: вывод запроса неверен.',
    'SYNTAX: Correct! Well done.': 'СИНТАКСИС: верно. Отличная работа.',
    'SYNTAX: The query is not parseable.': 'СИНТАКСИС: запрос не разбирается.',
    'The query is not parseable.': 'Запрос не разбирается.',
    'SEMANTICS: Correct! Well done.': 'СЕМАНТИКА: верно. Отличная работа.',
    'SEMANTICS: Since the query is not parseable, we could not verify the semantics.': 'СЕМАНТИКА: запрос не разбирается, поэтому семантику проверить нельзя.',
    'The query is not parseable. Therefore, the semantics could not be verified.': 'Запрос не разбирается, поэтому семантику проверить нельзя.',
    'SEMANTICS: The query does not have correct semantics.': 'СЕМАНТИКА: смысл запроса неверен.',
    'The query failed to process in syntax analysis.': 'Запрос не прошёл синтаксический разбор.',
    'DBMS crashed.': 'СУБД аварийно завершила работу.',
    'One or both statements are empty.': 'Один или оба оператора пусты.',
    'Statement type not handled.': 'Этот тип оператора не обрабатывается.',
    'No LIMIT/OFFSET clause present': 'Конструкция LIMIT/OFFSET отсутствует',
    'Excellent! Your query matches the reference query.': 'Отлично! Запрос совпадает с эталоном.',
    'Excellent! Your CREATE statement matches the reference.': 'Отлично! Оператор CREATE совпадает с эталоном.',
    'Excellent! Your CREATE VIEW statement matches the reference.': 'Отлично! Оператор CREATE VIEW совпадает с эталоном.',
    'Excellent! Your UPDATE statement matches the reference.': 'Отлично! Оператор UPDATE совпадает с эталоном.',
    'Excellent! Your DELETE statement matches the reference.': 'Отлично! Оператор DELETE совпадает с эталоном.',
    'Excellent! Your ASSERTION statement matches the reference.': 'Отлично! Оператор ASSERTION совпадает с эталоном.',
    'Excellent! Your INSERT statement matches the reference.': 'Отлично! Оператор INSERT совпадает с эталоном.',
    'Excellent! Your ALTER statement matches the reference.': 'Отлично! Оператор ALTER совпадает с эталоном.',
    '2️⃣ Correct Components:': '2️⃣ Верные компоненты:',
    '3️⃣ Issues found in the following components:': '3️⃣ Замечания по компонентам:',
    '❗ Problem Details:': '❗ Подробности:',
    '4️⃣ Next steps:': '4️⃣ Что сделать дальше:',
    '● None.': '● Нет.',
    'Basic SQL structure is mostly correct.': 'Базовая структура SQL в основном верна.',
    'Syntax issues detected in clauses or order.': 'В конструкциях или их порядке есть синтаксические ошибки.',
    'Joins and relationships inferred correctly.': 'Соединения и связи определены верно.',
    'Potential logical issues in joins or aggregations.': 'Возможны логические ошибки в соединениях или агрегатах.',
    'Output tuples align with expected test results.': 'Строки результата совпадают с ожидаемыми.',
    'Returned rows/values differ from expected outcomes.': 'Возвращённые строки или значения отличаются от ожидаемых.',
    'Review the SELECT clause to ensure you are selecting the correct columns, functions, or expressions as specified in the goal.': 'Проверьте SELECT: столбцы, функции и выражения должны соответствовать условию.',
    'Check the FROM clause to ensure you are using the correct tables and joins as required.': 'Проверьте FROM: таблицы и соединения должны соответствовать условию.',
    'Review the GROUP BY clause to ensure you are grouping by the correct columns or expressions.': 'Проверьте GROUP BY: группировка должна идти по нужным столбцам или выражениям.',
    'Check the HAVING clause to make sure the conditions applied to the grouped data are correct.': 'Проверьте HAVING: условия для сгруппированных данных должны быть верными.',
    'Adjust the ORDER BY clause to sort the results as specified.': 'Поправьте ORDER BY, чтобы сортировка совпала с условием.',
    'No answer provided': 'Ответ не дан',
    'This question has no model query.': 'У вопроса нет эталонного запроса.',
    'The grader returned no score.': 'Автопроверка не вернула оценку.',
    'Missing model queries': 'Не передан эталонный запрос',
    'Privileges are checked by effect, not by the wording of the command.': 'Права проверяются по результату, а не по тексту команды.',
};

function normalizeFeedback(text: string) {
    return text.replace(/\s+/g, ' ').trim();
}

function translateClausePiece(piece: string) {
    const trimmed = piece.trim();
    return CLAUSE_LABELS[trimmed] || trimmed;
}

export function statusLabel(status?: string | null): string {
    if (!status) return '';
    return STATUS_LABELS[status] ?? status;
}

export function difficultyLabel(value?: string | null): string {
    if (!value) return '';
    return DIFFICULTY_LABELS[value.toLowerCase()] ?? value;
}

export function roleLabel(role?: string | null, evaluator?: boolean): string {
    if (role === 'student' && evaluator) return 'курсант · ассистент';
    if (role === 'student') return 'курсант';
    if (role === 'instructor') return 'преподаватель';
    return role || '';
}

export function protocolLabel(value?: string | null): string {
    if (!value) return '';
    return PROTOCOL_LABELS[value] ?? value;
}

export function csvHeaderLabel(header: string): string {
    return CSV_HEADER_LABELS[header] ?? header;
}

/** Translate known grader/UI feedback lines. Leaves SQL and unknown instructor text unchanged. */
export function displayFeedback(text: string): string {
    if (!text) return text;
    const trimmed = text.trim().replace(/^["'«]+|["'»]+$/g, '').trim();
    if (FEEDBACK_EXACT[trimmed]) return FEEDBACK_EXACT[trimmed];
    const collapsed = normalizeFeedback(trimmed);
    const exactCollapsed = Object.keys(FEEDBACK_EXACT).find((key) => normalizeFeedback(key) === collapsed);
    if (exactCollapsed) return FEEDBACK_EXACT[exactCollapsed];

    let match = trimmed.match(/^SYNTAX MINOR ERROR: To make the query parseable, it was changed to, '([\s\S]+)'\.?$/);
    if (match) return `НЕБОЛЬШАЯ ОШИБКА СИНТАКСИСА: чтобы запрос разбирался, он был изменён на «${match[1]}».`;

    match = trimmed.match(/^SEMANTICS MINOR ERROR: To make the query have correct semantics, it was changed to, '([\s\S]+)'\.?$/);
    if (match) return `НЕБОЛЬШАЯ ОШИБКА СЕМАНТИКИ: чтобы смысл стал верным, запрос был изменён на «${match[1]}».`;

    match = trimmed.match(/^Query error: ([\s\S]+)$/);
    if (match) return `Ошибка запроса: ${match[1]}`;

    match = trimmed.match(/^Unsupported statement type: (\S+)$/);
    if (match) return `Неподдерживаемый тип оператора: ${match[1]}`;

    match = trimmed.match(/^The correct statement is a (\S+) but your statement is a (\S+)\.?$/);
    if (match) return `Эталонный оператор имеет тип ${match[1]}, а ваш — ${match[2]}.`;

    match = trimmed.match(/^Excellent! Your ([A-Z][A-Z ]+?) statement matches the reference\.?$/);
    if (match) return `Отлично! Оператор ${match[1].trim()} совпадает с эталоном.`;

    match = trimmed.match(/^✅\s*(.+)$/);
    if (match) return `✅ ${translateClausePiece(match[1])}`;

    match = trimmed.match(/^❌\s*(.+)$/);
    if (match) return `❌ ${translateClausePiece(match[1])}`;

    match = trimmed.match(/^No ([A-Z][A-Z /]+ clause) present$/);
    if (match) return `${translateClausePiece(match[1])} отсутствует`;

    match = trimmed.match(/^Autograder request failed: ([\s\S]+)$/);
    if (match) return `Не удалось запросить автопроверку: ${displayFeedback(match[1])}`;

    match = trimmed.match(/^Grader error \((\d+)\): ([\s\S]+)$/);
    if (match) return `Ошибка автопроверки (${match[1]}): ${match[2]}`;

    match = trimmed.match(/^Grader error \((\d+)\)$/);
    if (match) return `Ошибка автопроверки (${match[1]})`;

    match = trimmed.match(/^● The table name should be '([^']*)', but your query uses '([^']*)'\.?$/);
    if (match) return `● Имя таблицы должно быть «${match[1]}», а в ответе «${match[2]}».`;

    match = trimmed.match(/^● The table name should be '([^']*)', but is '([^']*)'\.?$/);
    if (match) return `● Имя таблицы должно быть «${match[1]}», а указано «${match[2]}».`;

    match = trimmed.match(/^● Your CREATE statement is missing these column\(s\): (.+)\.?$/);
    if (match) return `● В CREATE не хватает столбцов: ${match[1]}.`;

    match = trimmed.match(/^● Your CREATE statement includes extra column\(s\): (.+)\.?$/);
    if (match) return `● В CREATE есть лишние столбцы: ${match[1]}.`;

    match = trimmed.match(/^● The type for column '([^']*)' should be '([^']*)', but you have '([^']*)'\.?$/);
    if (match) return `● Тип столбца «${match[1]}» должен быть «${match[2]}», а указан «${match[3]}».`;

    match = trimmed.match(/^● Column '([^']*)' should (have|not have) a NOT NULL constraint, but your statement (has|does not have) it\.?$/);
    if (match) return `● Столбец «${match[1]}» ${match[2] === 'have' ? 'должен быть NOT NULL' : 'не должен быть NOT NULL'}, а в ответе ${match[3] === 'has' ? 'ограничение есть' : 'ограничения нет'}.`;

    match = trimmed.match(/^● DEFAULT for column '([^']*)' does not match the reference or could not be verified\.?$/);
    if (match) return `● Значение по умолчанию для столбца «${match[1]}» не совпадает с эталоном.`;

    match = trimmed.match(/^DROP is graded only when it names a table or a view\.?$/);
    if (match) return 'DROP проверяется только для таблицы или представления.';

    match = trimmed.match(/^The statement should drop '([^']*)', but it drops '([^']*)'\.?$/);
    if (match) return `Нужно удалить «${match[1]}», а удаляется «${match[2]}».`;

    match = trimmed.match(/^DROP must not name a different schema\.?$/);
    if (match) return 'DROP не должен указывать другую схему.';

    match = trimmed.match(/^IF EXISTS or CASCADE does not match the reference\.?$/);
    if (match) return 'IF EXISTS или CASCADE не совпадает с эталоном.';

    match = trimmed.match(/^💡 Change the table name to '([^']*)'\.?$/);
    if (match) return `💡 Измените имя таблицы на «${match[1]}».`;

    match = trimmed.match(/^💡 Add the missing column\(s\): (.+)\.?$/);
    if (match) return `💡 Добавьте столбцы: ${match[1]}.`;

    match = trimmed.match(/^💡 Remove the extra column\(s\): (.+)\.?$/);
    if (match) return `💡 Уберите лишние столбцы: ${match[1]}.`;

    match = trimmed.match(/^No CREATE statement found\.?$/);
    if (match) return 'Оператор CREATE не найден.';

    match = trimmed.match(/^🟢\s*Correct\.?$/);
    if (match) return '🟢 Верно.';

    match = trimmed.match(/^5️⃣\s*Additional Information:?$/);
    if (match) return '5️⃣ Дополнительно:';

    match = trimmed.match(/^●\s*Syntax Analysis:\s*([\s\S]*)$/);
    if (match) return `● Синтаксис: ${displayFeedback(match[1])}`;

    match = trimmed.match(/^●\s*Results Analysis:\s*([\s\S]*)$/);
    if (match) return `● Результат: ${displayFeedback(match[1])}`;

    match = trimmed.match(/^Correct semantics\.?$/);
    if (match) return 'Семантика верна.';

    match = trimmed.match(/^Correct results are contained within the query results\.?$/);
    if (match) return 'Нужные строки есть в результате запроса.';

    match = trimmed.match(/^Syntax minor error\. The query was changed to '([\s\S]+)' make it parseable\.?$/);
    if (match) return `Небольшая ошибка синтаксиса. Чтобы запрос разбирался, он был изменён на «${match[1]}».`;

    match = trimmed.match(/^Semantics minor error\. Maybe you meant '([\s\S]+)'\??$/);
    if (match) return `Небольшая ошибка семантики. Возможно, имелось в виду «${match[1]}».`;

    match = trimmed.match(/^Excellent! Your DROP statement matches the reference\.?$/);
    if (match) return 'Отлично! Оператор DROP совпадает с эталоном.';

    match = trimmed.match(/^This quiz was graded as an introductory quiz\. We placed more weight on syntax, then semantics and finally results\.?$/);
    if (match) return 'Проверка с приоритетом синтаксиса, затем семантики и результата.';

    match = trimmed.match(/^This quiz was graded as an intermediate quiz\. We placed more weight on semantics, then syntax and finally results\.?$/);
    if (match) return 'Проверка с приоритетом семантики, затем синтаксиса и результата.';

    match = trimmed.match(/^This quiz was graded as an advanced quiz\. We placed more weight on results, then semantics and finally syntax\.?$/);
    if (match) return 'Проверка с приоритетом результата, затем семантики и синтаксиса.';

    match = trimmed.match(/^There was an error in grading this quiz\.?$/);
    if (match) return 'При проверке произошла ошибка.';

    match = trimmed.match(/^(NOT NULL constraint|DEFAULT) for '([^']*)'$/);
    if (match) return match[1] === 'DEFAULT' ? `значение по умолчанию для «${match[2]}»` : `NOT NULL для «${match[2]}»`;

    const partLabels: Record<string, string> = {
        'Table name': 'имя таблицы',
        'Column names': 'имена столбцов',
        'DROP target': 'объект DROP',
        'Dropped relation': 'удаляемая таблица',
        'Schema of DROP': 'схема DROP',
        'DROP options': 'параметры DROP',
    };
    if (partLabels[trimmed]) return partLabels[trimmed];

    return text;
}

export function displayFeedbackList(lines: string[]): string[] {
    return lines.map((line) => displayFeedback(line));
}
