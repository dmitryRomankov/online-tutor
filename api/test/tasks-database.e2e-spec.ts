import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.js';
import { PostgresTasks } from '../src/tasks/infrastructure/postgres-tasks.js';

const url = process.env.AUTH_TEST_DATABASE_URL;
const databaseDescribe = url ? describe : describe.skip;
const content = {
  title: 'Past simple',
  prompt: 'Choose the past-tense verb.',
  choices: ['Visited', 'Visit'],
  correctChoiceIndex: 0,
};

const fillBlanks = {
  type: 'fill_blanks',
  title: 'Five past-tense verbs',
  prompt: 'Complete the passage in the past tense.',
  passage: 'I [1] home. We [2] dinner and [3] the table. I [4] a book and [5] a friend.',
  blanks: [['walked', 'went'], ['cooked'], ['cleared'], ['read'], ['called']],
};

const writtenResponse = {
  type: 'written_response',
  title: 'Weekend reflection',
  prompt: 'What did you do last weekend?',
};

databaseDescribe('US04–US06 task authoring against PostgreSQL', () => {
  let app: INestApplication;
  let db: pg.Client;
  const api = () => request(app.getHttpServer());

  async function register(role: 'TUTOR' | 'STUDENT') {
    const response = await api()
      .post('/api/auth/register')
      .send({
        name: 'Alex',
        lastname: 'Rivera',
        email: `${randomUUID()}@example.test`,
        password: 'abcde',
        role,
      })
      .expect(201);
    return {
      id: response.body.user.id as string,
      cookie: response.headers['set-cookie'][0].split(';')[0] as string,
    };
  }

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          DATABASE_URL: url,
          SESSION_SECRET: 'isolated-postgres-single-choice-test-secret',
          CLIENT_ORIGIN: 'http://localhost:3000',
          NODE_ENV: 'test',
        })
      )
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.close();
    await db?.end();
  });
  beforeEach(async () => {
    await db.query('DELETE FROM private.auth_rate_limits');
  });

  async function lessonVersion(ownerId: string) {
    const {
      rows: [lesson],
    } = await db.query('INSERT INTO lessons(owner_id) VALUES($1) RETURNING id', [ownerId]);
    const {
      rows: [version],
    } = await db.query(
      "INSERT INTO lesson_versions(lesson_id,version_no,title) VALUES($1,1,'Grammar') RETURNING id",
      [lesson.id]
    );
    return version.id as string;
  }

  const attach = (lessonId: string, taskVersionId: string) =>
    db.query(
      "INSERT INTO lesson_items(lesson_version_id,position,kind_code,task_version_id) VALUES($1,1,'task',$2)",
      [lessonId, taskVersionId]
    );

  async function startLive(ownedLesson: string, tutorId: string, studentId: string) {
    await db.query('UPDATE lesson_versions SET published_at=now() WHERE id=$1', [ownedLesson]);
    const {
      rows: [link],
    } = await db.query(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutorId, studentId]
    );
    const {
      rows: [session],
    } = await db.query(
      `INSERT INTO sessions(tutor_student_id,planned_lesson_id,scheduled_start,duration_minutes)
       SELECT $1,lesson_id,now(),60 FROM lesson_versions WHERE id=$2 RETURNING id`,
      [link.id, ownedLesson]
    );
    await db.query('SELECT public.start_session($1)', [session.id]);
    const {
      rows: [item],
    } = await db.query(
      `INSERT INTO session_items(session_id,lesson_item_id)
       SELECT $1,id FROM lesson_items WHERE lesson_version_id=$2 RETURNING id`,
      [session.id, ownedLesson]
    );
    await db.query('INSERT INTO session_active_items(session_id,session_item_id) VALUES($1,$2)', [
      session.id,
      item.id,
    ]);
    return item as { id: string };
  }

  it('round trips independent questions in all five formats and keeps pinned previews', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const question = (prompt: string, options: string[], keys: number[], accepted: string[] = []) =>
      ({ prompt, options, keys, accepted });
    const formats = {
      single_choice: [question('First?', ['Same', 'A'], [1]), question('Second?', ['B', 'Same'], [0])],
      multiple_selection: [question('First?', ['Same', 'A'], [0, 1]), question('Second?', ['B', 'Same'], [1])],
      written_response: [question('First?', [], []), question('Second?', [], [])],
      error_correction: [question('First?', [], [], ['I went.']), question('Second?', [], [], ['She went.'])],
      word_ordering: [question('First?', ['go', 'I'], [1, 0]), question('Second?', ['go', 'we'], [1, 0])],
    };
    for (const [type, questions] of Object.entries(formats)) {
      const input = { type, title: type, prompt: '', questions };
      const { body: original } = await api().post('/api/tasks').set('Cookie', tutor.cookie).send(input).expect(201);
      await api().get(`/api/tasks/${original.id}`).set('Cookie', tutor.cookie).expect(200, original);
      if (type === 'single_choice') {
        const lesson = await lessonVersion(tutor.id);
        await attach(lesson, original.versionId);
        const item = await startLive(lesson, tutor.id, student.id);
        const { rows: [session] } = await db.query(
          'SELECT session_id, activation_revision FROM session_active_items WHERE session_item_id=$1',
          [item.id]
        );
        const path = `/api/sessions/${session.session_id}`;
        const { body: live } = await api().get(`${path}/classroom-state`)
          .set('Cookie', student.cookie).expect(200);
        const [first, second] = live.items[0].task.inputs;
        expect([first.label, second.label]).toEqual(['First?', 'Second?']);
        expect(first.choices[0].id).not.toBe(second.choices[1].id);
        const answer = (field: { id: string }, value: string) =>
          api().put(`${path}/items/${item.id}/answers/${field.id}`).set('Cookie', student.cookie)
            .send({ activationRevision: session.activation_revision, expectedRevision: 0,
              clientEventId: randomUUID(), value });
        await answer(first, second.choices[0].id).expect(400);
        await answer(first, first.choices[1].id).expect(200);
        await answer(second, second.choices[0].id).expect(200);
        const { body: reviewed } = await api().get(`${path}/classroom-state`)
          .set('Cookie', tutor.cookie).expect(200);
        expect(reviewed.taskProgress).toMatchObject({ answered: 2, required: 2 });
        expect(reviewed.items[0].tutorAnswerKey.map((entry: { solutions: string[] }) => entry.solutions))
          .toEqual([['A'], ['B']]);

        const { rows: [link] } = await db.query(
          'SELECT id FROM tutor_students WHERE tutor_id=$1 AND student_id=$2',
          [tutor.id, student.id]
        );
        const homeworkId = randomUUID();
        await api().post('/api/homework').set('Cookie', tutor.cookie).send({
          id: homeworkId, title: 'Independent choices', connectionId: link.id,
          dueAt: null, taskVersionIds: [original.versionId],
        }).expect(201);
        const homeworkPath = `/api/homework/${homeworkId}`;
        const { body: homework } = await api().get(homeworkPath).set('Cookie', student.cookie).expect(200);
        expect(homework.tasks[0]).toMatchObject({ versionId: original.versionId, questionSet: true });
        expect(homework.work.inputs.map((input: { label: string }) => input.label)).toEqual(['First?', 'Second?']);
        const [one, two] = homework.work.inputs;
        for (const [field, choiceId] of [[one, first.choices[1].id], [two, second.choices[0].id]]) {
          await api().put(`${homeworkPath}/items/${field.itemId}/inputs/${field.id}/answer`)
            .set('Cookie', student.cookie).send({
              revisionId: homework.work.revisionId, clientEventId: randomUUID(), expectedRevision: 0,
              value: choiceId,
            }).expect(200);
        }
        const { body: submitted } = await api().post(`${homeworkPath}/submit`)
          .set('Cookie', student.cookie)
          .send({ revisionId: homework.work.revisionId, expectedRevisions: [1, 1] }).expect(200);
        expect(submitted.feedback.inputs.map((entry: { outcome: string }) => entry.outcome))
          .toEqual(['correct', 'correct']);
      }
      const { body: updated } = await api().put(`/api/tasks/${original.id}`).set('Cookie', tutor.cookie)
        .send({ ...input, expectedVersion: 1, questions: [...questions].reverse() }).expect(200);
      expect(updated.versionId).not.toBe(original.versionId);
      const { body: pinned } = await api().get(`/api/lessons/tasks/${original.versionId}`)
        .set('Cookie', tutor.cookie).expect(200);
      expect(pinned.questions).toEqual(questions.map(({ prompt, options }) => ({ prompt, options })));
      expect(pinned.latest.versionId).toBe(updated.versionId);
    }
  }, 30_000);

  it('publishes and reads all seven additional task formats', async () => {
    const tutor = await register('TUTOR');
    const {
      rows: [image],
    } = await db.query<{ id: string }>(
      `INSERT INTO public.assets(owner_id,object_key,media_type,byte_size)
       VALUES($1,$2,'image/png',1) RETURNING id`,
      [tutor.id, randomUUID()]
    );
    const options = ['One', 'Two'];
    const choice = (index: number) => ({
      label: `Input ${index + 1}`,
      keys: [index],
      accepted: [],
    });
    const text = { label: 'Answer', keys: [], accepted: ['went'] };
    const fixtures = [
      { type: 'multiple_selection', options, fields: [{ ...choice(0), keys: [0, 1] }] },
      { type: 'true_false', options: ['True', 'False'], fields: [choice(0), choice(1)] },
      { type: 'matching', options, fields: [choice(0), choice(1)] },
      { type: 'word_ordering', options, fields: [{ ...choice(0), keys: [1, 0] }] },
      { type: 'categorization', options, fields: [choice(1), choice(1)] },
      { type: 'error_correction', options: [], fields: [text] },
      {
        type: 'image_labeling',
        options: [],
        imageAssetId: image.id,
        fields: [{ ...text, marker: { x: 25, y: 50 } }],
      },
    ];
    for (const fixture of fixtures) {
      const content = { ...fixture, title: fixture.type, prompt: 'Complete the exercise.' };
      const { body: task } = await api()
        .post('/api/tasks')
        .set('Cookie', tutor.cookie)
        .send(content)
        .expect(201);
      await api().get(`/api/tasks/${task.id}`).set('Cookie', tutor.cookie).expect(200, task);
      const { body: updated } = await api()
        .put(`/api/tasks/${task.id}`)
        .set('Cookie', tutor.cookie)
        .send({ ...content, expectedVersion: 1 })
        .expect(200);
      expect(updated.version).toBe(2);
      expect(updated.versionId).not.toBe(task.versionId);
    }
  });

  it('creates an assignable task, lists it without a key, and restricts detail and edits to its owner', async () => {
    const tutor = await register('TUTOR');
    const other = await register('TUTOR');
    const student = await register('STUDENT');
    await api().get('/api/tasks').expect(401);
    await api().post('/api/tasks').set('Cookie', student.cookie).send(content).expect(403);
    const { body: task } = await api()
      .post('/api/tasks')
      .set('Cookie', tutor.cookie)
      .send({ ...content, title: '  Past simple  ' })
      .expect(201);
    expect(task).toMatchObject({ ...content, version: 1 });
    await api()
      .get('/api/tasks')
      .set('Cookie', tutor.cookie)
      .expect(200, [
        {
          id: task.id,
          version: 1,
          versionId: task.versionId,
          title: content.title,
          type: 'single_choice',
          description: content.prompt,
        },
      ]);
    await api().get('/api/tasks').set('Cookie', other.cookie).expect(200, []);
    await api().get(`/api/tasks/${task.id}`).set('Cookie', student.cookie).expect(403);
    await api().get(`/api/tasks/${task.id}`).set('Cookie', other.cookie).expect(404);
    await api()
      .put(`/api/tasks/${task.id}`)
      .set('Cookie', other.cookie)
      .send({ ...content, expectedVersion: 1 })
      .expect(404);
    await api().get(`/api/tasks/${task.id}`).set('Cookie', tutor.cookie).expect(200, task);
  });

  it('rejects incomplete saves and rolls back all rows if publishing fails', async () => {
    const tutor = await register('TUTOR');
    for (const invalid of [
      { ...content, prompt: '   ' },
      { ...content, choices: ['Only one'] },
      { ...content, choices: ['One', ' '] },
      { ...content, correctChoiceIndex: 2 },
      { ...content, correctChoiceIndex: [0, 1] },
    ]) {
      await api().post('/api/tasks').set('Cookie', tutor.cookie).send(invalid).expect(400);
    }
    await expect(
      app
        .get(PostgresTasks)
        .save(tutor.id, { ...content, type: 'single_choice', correctChoiceIndex: 10 })
    ).rejects.toMatchObject({ code: 'unavailable' });
    const {
      rows: [result],
    } = await db.query('SELECT count(*)::int AS count FROM tasks WHERE owner_id=$1', [tutor.id]);
    expect(result.count).toBe(0);
  });

  it('serializes concurrent edits and preserves assigned versions and their keys', async () => {
    const tutor = await register('TUTOR');
    const other = await register('TUTOR');
    const student = await register('STUDENT');
    const { body: original } = await api()
      .post('/api/tasks')
      .set('Cookie', tutor.cookie)
      .send(content)
      .expect(201);
    const ownedLesson = await lessonVersion(tutor.id);
    await attach(ownedLesson, original.versionId);
    await expect(attach(await lessonVersion(other.id), original.versionId)).rejects.toMatchObject({
      code: '23514',
    });
    const {
      rows: [draft],
    } = await db.query(
      "INSERT INTO task_versions(task_id,version_no,type_code,title,prompt) VALUES($1,2,'single_choice','Draft','Prompt') RETURNING id",
      [original.id]
    );
    await expect(attach(await lessonVersion(tutor.id), draft.id)).rejects.toMatchObject({
      code: '23514',
    });

    const edit = () =>
      api()
        .put(`/api/tasks/${original.id}`)
        .set('Cookie', tutor.cookie)
        .send({
          ...content,
          title: 'Updated past simple',
          correctChoiceIndex: 1,
          expectedVersion: 1,
        });
    const results = await Promise.all([edit(), edit()]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const saved = results.find(({ status }) => status === 200)!.body;
    expect(saved).toMatchObject({ id: original.id, version: 3, correctChoiceIndex: 1 });
    await api().get(`/api/tasks/${original.id}`).set('Cookie', tutor.cookie).expect(200, saved);
    const { rows } = await db.query(
      `SELECT li.task_version_id,c.label FROM public.lesson_items li
       JOIN public.task_inputs i ON i.task_version_id=li.task_version_id
       JOIN private.task_choice_keys k ON k.input_id=i.id
       JOIN public.task_choices c ON c.id=k.choice_id
       WHERE li.lesson_version_id=$1`,
      [ownedLesson]
    );
    expect(rows).toEqual([{ task_version_id: original.versionId, label: 'Visited' }]);
    const item = await startLive(ownedLesson, tutor.id, student.id);
    const {
      rows: [response],
    } = await db.query(
      `INSERT INTO responses(input_id,session_item_id)
       SELECT id,$1 FROM task_inputs WHERE task_version_id=$2 RETURNING id`,
      [item.id, original.versionId]
    );
    await db.query('BEGIN');
    try {
      const {
        rows: [revision],
      } = await db.query(
        'INSERT INTO response_revisions(response_id,revision_no,client_event_id) VALUES($1,1,$2) RETURNING id',
        [response.id, randomUUID()]
      );
      await db.query(
        `INSERT INTO response_choice_values(response_revision_id,choice_id,position)
         SELECT $1,id,1 FROM task_choices WHERE task_version_id=$2 AND position=1`,
        [revision.id, original.versionId]
      );
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    const released = () =>
      db.query('SELECT is_correct FROM released_live_results WHERE response_id=$1', [response.id]);
    expect((await released()).rows).toEqual([]);
    await db.query('INSERT INTO feedback_releases(session_item_id) VALUES($1)', [item.id]);
    expect((await released()).rows).toEqual([{ is_correct: true }]);
  });
  it('validates numbered markers and accepted answers and keeps authoring keys private', async () => {
    const tutor = await register('TUTOR');
    const other = await register('TUTOR');
    const student = await register('STUDENT');
    const create = (input: object) =>
      api().post('/api/tasks').set('Cookie', tutor.cookie).send(input);
    for (const invalid of [
      { ...fillBlanks, passage: 'No markers' },
      { ...fillBlanks, passage: '[2] [1] [3] [4] [5]' },
      { ...fillBlanks, passage: '[1] [1] [3] [4] [5]' },
      { ...fillBlanks, blanks: [['only one']] },
      { ...fillBlanks, blanks: [[], ...fillBlanks.blanks.slice(1)] },
      { ...fillBlanks, blanks: [['  '], ...fillBlanks.blanks.slice(1)] },
      { ...fillBlanks, blanks: [['went', ' WENT '], ...fillBlanks.blanks.slice(1)] },
    ]) {
      await create(invalid).expect(400);
    }
    await api().get('/api/tasks').set('Cookie', tutor.cookie).expect(200, []);

    const { body: saved } = await create(fillBlanks).expect(201);
    expect(saved).toMatchObject({ ...fillBlanks, version: 1 });
    await api()
      .get('/api/tasks')
      .set('Cookie', tutor.cookie)
      .expect(200, [
        {
          id: saved.id,
          versionId: saved.versionId,
          version: 1,
          title: fillBlanks.title,
          type: 'fill_blanks',
          description: fillBlanks.prompt,
        },
      ]);
    const path = `/api/tasks/${saved.id}`;
    await api().get(path).set('Cookie', tutor.cookie).expect(200, saved);
    await api().get(path).set('Cookie', other.cookie).expect(404);
    await api().get(path).set('Cookie', student.cookie).expect(403);
    await api()
      .put(path)
      .set('Cookie', other.cookie)
      .send({ ...fillBlanks, expectedVersion: 1 })
      .expect(404);
    await api()
      .put(path)
      .set('Cookie', tutor.cookie)
      .send({ ...content, expectedVersion: 1 })
      .expect(400);
  });

  it('reads older fill-blanks versions with a passage reconstructed from existing input labels', async () => {
    const tutor = await register('TUTOR');
    const {
      rows: [task],
    } = await db.query('INSERT INTO tasks(owner_id) VALUES($1) RETURNING id', [tutor.id]);
    const {
      rows: [version],
    } = await db.query(
      `INSERT INTO task_versions(task_id,version_no,type_code,title,prompt)
       VALUES($1,1,'fill_blanks','Legacy','Complete each sentence.') RETURNING id,passage`,
      [task.id]
    );
    await db.query(
      `INSERT INTO task_inputs(task_version_id,position,kind_code,label)
       SELECT $1,n,'text','Complete sentence ' || n FROM generate_series(1,5) AS n`,
      [version.id]
    );
    await db.query(
      `INSERT INTO private.task_text_keys(input_id,variant_no,accepted_text)
       SELECT id,1,'answer' FROM task_inputs WHERE task_version_id=$1`,
      [version.id]
    );
    await db.query('UPDATE task_versions SET published_at=now() WHERE id=$1', [version.id]);
    expect(version.passage).toBeNull();
    const saved = await app.get(PostgresTasks).find(tutor.id, task.id);
    expect(saved).toMatchObject({
      type: 'fill_blanks',
      passage: Array.from({ length: 5 }, (_, index) => {
        const number = index + 1;
        return `Complete sentence ${number} [${number}]`;
      }).join('\n'),
    });
  });

  it('grades alternatives on the assigned version and reports 60% for three non-whitespace answers', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const { body: original } = await api()
      .post('/api/tasks')
      .set('Cookie', tutor.cookie)
      .send(fillBlanks)
      .expect(201);
    const lesson = await lessonVersion(tutor.id);
    await attach(lesson, original.versionId);

    const edit = {
      ...fillBlanks,
      passage: fillBlanks.passage + ' It was a good day.',
      blanks: [['ran'], ...fillBlanks.blanks.slice(1)],
      expectedVersion: 1,
    };
    const path = `/api/tasks/${original.id}`;
    const { body: updated } = await api()
      .put(path)
      .set('Cookie', tutor.cookie)
      .send(edit)
      .expect(200);
    expect(updated).toMatchObject({ passage: edit.passage, blanks: edit.blanks, version: 2 });
    await api().put(path).set('Cookie', tutor.cookie).send(edit).expect(409);

    const {
      rows: [preserved],
    } = await db.query('SELECT passage FROM task_versions WHERE id=$1', [original.versionId]);
    expect(preserved.passage).toBe(fillBlanks.passage);
    const item = await startLive(lesson, tutor.id, student.id);
    await db.query(
      `INSERT INTO responses(input_id,session_item_id)
       SELECT id,$1 FROM task_inputs WHERE task_version_id=$2 AND position<=4`,
      [item.id, original.versionId]
    );
    const { rows: responses } = await db.query(
      `SELECT r.id,i.position FROM responses r JOIN task_inputs i ON i.id=r.input_id
       WHERE r.session_item_id=$1 ORDER BY i.position`,
      [item.id]
    );
    const answers = [' \tWENT\n', 'cooked!', 'cleared', '\t\n\u00a0'];
    for (const [index, answer] of answers.entries()) {
      await db.query(
        'INSERT INTO response_revisions(response_id,revision_no,client_event_id,text_value) VALUES($1,1,$2,$3)',
        [responses[index].id, randomUUID(), answer]
      );
    }
    const {
      rows: [progress],
    } = await db.query(
      'SELECT required_inputs,answered_inputs,answered_percent FROM live_task_progress WHERE session_item_id=$1',
      [item.id]
    );
    expect(progress).toEqual({
      required_inputs: '5',
      answered_inputs: '3',
      answered_percent: '60.00',
    });
    const released = () =>
      db.query(
        `SELECT i.position,e.is_answered,e.is_correct FROM released_live_results e
       JOIN responses r ON r.id=e.response_id JOIN task_inputs i ON i.id=r.input_id
       WHERE e.session_item_id=$1 ORDER BY i.position`,
        [item.id]
      );
    expect((await released()).rows).toEqual([]);
    await db.query('INSERT INTO feedback_releases(session_item_id) VALUES($1)', [item.id]);
    expect((await released()).rows).toEqual([
      { position: 1, is_answered: true, is_correct: true },
      { position: 2, is_answered: true, is_correct: false },
      { position: 3, is_answered: true, is_correct: true },
      { position: 4, is_answered: false, is_correct: false },
    ]);
  });

  it('publishes one required text input without keys and enforces written task ownership and versioning', async () => {
    const tutor = await register('TUTOR');
    const other = await register('TUTOR');
    const student = await register('STUDENT');
    const create = (input: object, cookie = tutor.cookie) =>
      api().post('/api/tasks').set('Cookie', cookie).send(input);
    for (const invalid of [
      { ...writtenResponse, title: ' ' },
      { ...writtenResponse, prompt: ' ' },
      { ...writtenResponse, choices: ['one', 'two'], correctChoiceIndex: 0 },
      { ...writtenResponse, blanks: [['answer']] },
      { ...writtenResponse, acceptedAnswers: ['answer'] },
    ])
      await create(invalid).expect(400);
    await create(writtenResponse, student.cookie).expect(403);
    const { body: original } = await create(writtenResponse).expect(201);
    expect(original).toEqual({
      ...writtenResponse,
      id: expect.any(String),
      versionId: expect.any(String),
      version: 1,
    });
    await api()
      .get('/api/tasks')
      .set('Cookie', tutor.cookie)
      .expect(200, [
        {
          id: original.id,
          versionId: original.versionId,
          version: 1,
          title: writtenResponse.title,
          type: 'written_response',
          description: writtenResponse.prompt,
        },
      ]);

    const path = `/api/tasks/${original.id}`;
    await api().get(path).set('Cookie', tutor.cookie).expect(200, original);
    await api().get(path).set('Cookie', student.cookie).expect(403);
    await api().get(path).set('Cookie', other.cookie).expect(404);
    const lesson = await lessonVersion(tutor.id);
    await attach(lesson, original.versionId);
    const updated = { ...writtenResponse, prompt: 'Describe your last holiday.' };
    const edit = (input: object, cookie = tutor.cookie) =>
      api()
        .put(path)
        .set('Cookie', cookie)
        .send({ ...input, expectedVersion: 1 });
    await edit(updated, other.cookie).expect(404);
    await edit(fillBlanks).expect(400);
    const { body: saved } = await edit(updated).expect(200);
    await edit(updated).expect(409);
    await api().get(path).set('Cookie', tutor.cookie).expect(200, saved);
    expect(saved).toMatchObject({ ...updated, version: 2 });
    const assignment = await db.query(
      'SELECT task_version_id FROM lesson_items WHERE lesson_version_id=$1',
      [lesson]
    );
    expect(assignment.rows).toEqual([{ task_version_id: original.versionId }]);

    const { rows } = await db.query(
      `SELECT v.prompt,i.kind_code,i.required,i.label,
              EXISTS (SELECT 1 FROM private.task_text_keys k WHERE k.input_id=i.id) AS has_text_key,
              EXISTS (SELECT 1 FROM public.task_choices c WHERE c.task_version_id=v.id) AS has_choices
       FROM task_versions v JOIN task_inputs i ON i.task_version_id=v.id
       WHERE v.task_id=$1 AND v.published_at IS NOT NULL ORDER BY v.version_no,i.position`,
      [original.id]
    );
    expect(rows).toEqual(
      [writtenResponse.prompt, updated.prompt].map((prompt) => ({
        prompt,
        kind_code: 'text',
        required: true,
        label: prompt,
        has_text_key: false,
        has_choices: false,
      }))
    );
  });

  it('counts only non-whitespace writing and reviews only the submitted answer revision', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const { body: task } = await api()
      .post('/api/tasks')
      .set('Cookie', tutor.cookie)
      .send(writtenResponse)
      .expect(201);
    const lesson = await lessonVersion(tutor.id);
    await attach(lesson, task.versionId);
    const liveItem = await startLive(lesson, tutor.id, student.id);
    const {
      rows: [input],
    } = await db.query('SELECT id FROM task_inputs WHERE task_version_id=$1', [task.versionId]);
    const {
      rows: [live],
    } = await db.query(
      'INSERT INTO responses(input_id,session_item_id) VALUES($1,$2) RETURNING id',
      [input.id, liveItem.id]
    );
    const write = async (responseId: string, revision: number, text: string) => {
      const {
        rows: [saved],
      } = await db.query(
        'INSERT INTO response_revisions(response_id,revision_no,client_event_id,text_value) VALUES($1,$2,$3,$4) RETURNING id',
        [responseId, revision, randomUUID(), text]
      );
      return saved.id as string;
    };
    const progress = async () =>
      (
        await db.query('SELECT answered_percent FROM live_task_progress WHERE session_item_id=$1', [
          liveItem.id,
        ])
      ).rows[0].answered_percent;
    await write(live.id, 1, '\t\n\u00a0');
    expect(await progress()).toBe('0.00');
    const savedLive = await write(live.id, 2, 'I went to the park.');
    expect(await progress()).toBe('100.00');
    const released = () =>
      db.query(
        'SELECT response_revision_id,is_correct FROM released_live_results WHERE session_item_id=$1',
        [liveItem.id]
      );
    expect((await released()).rows).toEqual([]);
    await db.query('INSERT INTO feedback_releases(session_item_id) VALUES($1)', [liveItem.id]);
    expect((await released()).rows).toEqual([
      { response_revision_id: savedLive, is_correct: null },
    ]);

    const {
      rows: [assignment],
    } = await db.query(
      `INSERT INTO homework_assignments(tutor_student_id,title)
       SELECT id,'Reflection' FROM tutor_students WHERE tutor_id=$1 AND student_id=$2 RETURNING id`,
      [tutor.id, student.id]
    );
    const {
      rows: [item],
    } = await db.query(
      'INSERT INTO homework_items(assignment_id,task_version_id,position) VALUES($1,$2,1) RETURNING id',
      [assignment.id, task.versionId]
    );
    const {
      rows: [homework],
    } = await db.query(
      'INSERT INTO homework_revisions(assignment_id,revision_no) VALUES($1,1) RETURNING id',
      [assignment.id]
    );
    const {
      rows: [response],
    } = await db.query(
      'INSERT INTO responses(input_id,homework_revision_id,homework_item_id) VALUES($1,$2,$3) RETURNING id',
      [input.id, homework.id, item.id]
    );
    const previous = await write(response.id, 1, 'First draft.');
    const submitted = await write(response.id, 2, 'I went to the park and walked home.');
    const review = (responseRevisionId: string) =>
      db.query(
        "INSERT INTO homework_feedback_comments(response_revision_id,comment) VALUES($1,'Good detail.')",
        [responseRevisionId]
      );
    await expect(review(submitted)).rejects.toMatchObject({ code: '23514' });
    await db.query('UPDATE homework_revisions SET submitted_at=now() WHERE id=$1', [homework.id]);
    const status = async () =>
      (
        await db.query(
          'SELECT status FROM homework_revision_status WHERE homework_revision_id=$1',
          [homework.id]
        )
      ).rows[0].status;
    expect(await status()).toBe('awaiting_review');
    await expect(review(previous)).rejects.toMatchObject({ code: '23514' });
    expect(await status()).toBe('awaiting_review');
    await review(submitted);
    expect(await status()).toBe('reviewed');
  });
});
