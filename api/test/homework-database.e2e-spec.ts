import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.js';
import { LessonImageStorage } from '../src/lessons/application/lesson-images.js';

const url = process.env.AUTH_TEST_DATABASE_URL;
const databaseDescribe = url ? describe : describe.skip;

databaseDescribe('US21 homework assignment', () => {
  let app: INestApplication;
  let db: pg.Client;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query('DELETE FROM private.auth_rate_limits');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          DATABASE_URL: url,
          SESSION_SECRET: 'isolated-postgres-homework-test-secret',
          CLIENT_ORIGIN: 'http://localhost:3000',
          NODE_ENV: 'test',
        })
      )
      .overrideProvider(LessonImageStorage)
      .useValue({
        get: async () =>
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(Uint8Array.of(1));
              controller.close();
            },
          }),
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await db?.end();
  });

  async function register(role: 'TUTOR' | 'STUDENT') {
    const response = await api()
      .post('/api/auth/register')
      .send({
        name: 'Alex',
        lastname: 'Rivera',
        email: `homework.${randomUUID()}@example.test`,
        password: 'abcde',
        role,
      })
      .expect(201);
    return {
      id: response.body.user.id as string,
      cookie: response.headers['set-cookie'][0].split(';')[0] as string,
    };
  }

  it('autosaves and grades all seven additional formats in pinned homework', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const {
      rows: [link],
    } = await db.query<{ id: string }>(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutor.id, student.id]
    );
    const {
      rows: [image],
    } = await db.query<{ id: string }>(
      `INSERT INTO public.assets(owner_id,object_key,media_type,byte_size)
       VALUES($1,$2,'image/png',1) RETURNING id`,
      [tutor.id, randomUUID()]
    );
    const choice = (keys: number[]) => ({ label: 'Answer', keys, accepted: [] });
    const text = { label: 'Answer', keys: [], accepted: ['went'] };
    const fixtures = [
      { type: 'multiple_selection', options: ['A', 'B', 'C'], fields: [choice([0, 2])] },
      { type: 'true_false', options: ['True', 'False'], fields: [choice([1])] },
      { type: 'matching', options: ['A', 'B'], fields: [choice([0]), choice([1])] },
      { type: 'word_ordering', options: ['home', 'I', 'went'], fields: [choice([1, 2, 0])] },
      { type: 'categorization', options: ['A', 'B'], fields: [choice([1])] },
      { type: 'error_correction', options: [], fields: [text] },
      {
        type: 'image_labeling',
        options: [],
        imageAssetId: image.id,
        fields: [{ ...text, marker: { x: 25, y: 50 } }],
      },
    ];
    const taskVersionIds: string[] = [];
    for (const fixture of fixtures) {
      const { body } = await api()
        .post('/api/tasks')
        .set('Cookie', tutor.cookie)
        .send({ ...fixture, title: fixture.type, prompt: 'Complete the exercise.' })
        .expect(201);
      taskVersionIds.push(body.versionId);
    }
    const id = randomUUID();
    await api()
      .post('/api/homework')
      .set('Cookie', tutor.cookie)
      .send({
        id,
        title: 'Additional exercises',
        connectionId: link.id,
        taskVersionIds,
        dueAt: null,
      })
      .expect(201);
    const path = `/api/homework/${id}`;
    const { body: draft } = await api().get(path).set('Cookie', student.cookie).expect(200);
    expect(draft.feedback).toBeNull();
    const outsider = await register('STUDENT');
    const labelTask = draft.tasks.find((task: { hasImage?: boolean }) => task.hasImage);
    await api()
      .get(`${path}/items/${labelTask.id}/image`)
      .set('Cookie', student.cookie)
      .expect('Content-Type', /image\/png/)
      .expect(200);
    await api()
      .get(`${path}/items/${labelTask.id}/image`)
      .set('Cookie', outsider.cookie)
      .expect(404);
    await api()
      .get(`${path}/items/${draft.tasks[0].id}/image`)
      .set('Cookie', student.cookie)
      .expect(404);

    const expected = fixtures.flatMap((fixture) => fixture.fields.map(({ keys }) => keys));
    for (const [index, input] of (
      draft.work.inputs as {
        id: string;
        itemId: string;
        kind: string;
        choices: { id: string }[];
      }[]
    ).entries()) {
      const ids = expected[index].map((key) => input.choices[key].id);
      const value =
        input.kind === 'text' ? ' WENT ' : input.kind === 'single_choice' ? ids[0] : ids;
      const edit = {
        value,
        clientEventId: randomUUID(),
        expectedRevision: 0,
        revisionId: draft.work.revisionId,
      };
      const save = () =>
        api()
          .put(`${path}/items/${input.itemId}/inputs/${input.id}/answer`)
          .set('Cookie', student.cookie)
          .send(edit);
      const { body: receipt } = await save().expect(200);
      await save().expect(200, receipt);
    }
    const { body: submitted } = await api()
      .post(`${path}/submit`)
      .set('Cookie', student.cookie)
      .send({ revisionId: draft.work.revisionId, expectedRevisions: expected.map(() => 1) })
      .expect(200);
    expect(submitted.feedback.inputs.map((input: { outcome: string }) => input.outcome)).toEqual(
      expected.map(() => 'correct')
    );
  });

  it('pins ordered tasks, isolates response streams and keeps history after unlinking', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const outsider = await register('STUDENT');
    const {
      rows: [link],
    } = await db.query(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutor.id, student.id]
    );
    const taskInput = {
      type: 'written_response',
      title: 'Reflection',
      prompt: 'What did you learn?',
    };
    const first = (
      await api().post('/api/tasks').set('Cookie', tutor.cookie).send(taskInput).expect(201)
    ).body;
    const second = (
      await api()
        .post('/api/tasks')
        .set('Cookie', tutor.cookie)
        .send({
          ...taskInput,
          type: 'single_choice',
          title: 'Practice',
          choices: ['One', 'Two'],
          correctChoiceIndex: 1,
        })
        .expect(201)
    ).body;
    const third = (
      await api()
        .post('/api/tasks')
        .set('Cookie', tutor.cookie)
        .send({
          type: 'fill_blanks',
          title: 'Grammar',
          prompt: 'Complete the sentence.',
          passage: 'I [1] home.',
          blanks: [['went', 'headed']],
        })
        .expect(201)
    ).body;
    const fourth = (
      await api()
        .post('/api/tasks')
        .set('Cookie', tutor.cookie)
        .send({ ...taskInput, title: 'Follow-up reflection' })
        .expect(201)
    ).body;
    const input = {
      id: randomUUID(),
      title: 'Weekend practice',
      connectionId: link.id,
      taskVersionIds: [second.versionId, first.versionId, third.versionId, fourth.versionId],
      dueAt: null as string | null,
    };
    const assign = (payload: typeof input, cookie = tutor.cookie) =>
      api().post('/api/homework').set('Cookie', cookie).send(payload);

    await assign(input, student.cookie).expect(403);
    await assign({ ...input, id: randomUUID(), dueAt: '2000-01-01T00:00:00Z' }).expect(400);
    const withDeadline = await assign({
      ...input,
      id: randomUUID(),
      dueAt: '2099-01-01T00:00:00Z',
    }).expect(201);
    expect(withDeadline.body.dueAt).toBe('2099-01-01T00:00:00.000Z');
    await Promise.all([assign(input).expect(201), assign(input).expect(201)]);
    await assign({ ...input, title: 'Different title' }).expect(409);
    const { rows } = await db.query(
      'SELECT session_item_id FROM responses WHERE homework_revision_id IN (SELECT id FROM homework_revisions WHERE assignment_id=$1)',
      [input.id]
    );
    expect(rows).toEqual(Array.from({ length: 4 }, () => ({ session_item_id: null })));

    await api()
      .put(`/api/tasks/${first.id}`)
      .set('Cookie', tutor.cookie)
      .send({ ...taskInput, title: 'New version', expectedVersion: first.version })
      .expect(200);
    const staleId = randomUUID();
    await assign({ ...input, id: staleId }).expect(409);
    expect(
      (await db.query('SELECT id FROM homework_assignments WHERE id=$1', [staleId])).rowCount
    ).toBe(0);

    const detailPath = `/api/homework/${input.id}`;
    await api().get(detailPath).set('Cookie', outsider.cookie).expect(404);
    await api().get('/api/homework').set('Cookie', outsider.cookie).expect(200, []);
    const detail = await api().get(detailPath).set('Cookie', student.cookie).expect(200);
    expect(detail.headers['cache-control']).toBe('private, no-store');
    expect(detail.body.tasks.map((task: { title: string }) => task.title)).toEqual([
      'Practice',
      'Reflection',
      'Grammar',
      'Follow-up reflection',
    ]);
    expect(detail.body.tasks[0].choices).toEqual(['One', 'Two']);
    expect(detail.body.feedback).toBeNull();
    expect(JSON.stringify(detail.body)).not.toContain('went');
    expect(Object.keys(detail.body.tasks[0]).sort()).toEqual([
      'choices',
      'id',
      'passage',
      'prompt',
      'title',
      'versionId',
    ]);
    expect(
      (await api().get(detailPath).set('Cookie', tutor.cookie).expect(200)).body.work
    ).toBeNull();
    const { revisionId, inputs } = detail.body.work as {
      revisionId: string;
      inputs: { id: string; itemId: string; choices: { id: string }[] }[];
    };
    const submit = (expectedRevisions: number[]) =>
      api()
        .post(`${detailPath}/submit`)
        .set('Cookie', student.cookie)
        .send({ revisionId, expectedRevisions });
    const incomplete = await submit([0, 0, 0, 0]).expect(422);
    expect(incomplete.body).not.toHaveProperty('feedback');
    const {
      rows: [visibility],
    } = await db.query(
      `SELECT
        (SELECT count(*)::int FROM public.submitted_homework_feedback
          WHERE homework_revision_id = $1) AS draft_rows,
        has_table_privilege('tutor_app', 'public.submitted_homework_feedback', 'SELECT') AS app_can_read,
        has_table_privilege('tutor_reporter', 'public.submitted_homework_feedback', 'SELECT') AS reporter_can_read`,
      [revisionId]
    );
    expect(visibility).toEqual({ draft_rows: 0, app_can_read: true, reporter_can_read: false });
    const save = (
      index: number,
      edit: { value: string; clientEventId: string; expectedRevision: number },
      cookie = student.cookie
    ) =>
      api()
        .put(`${detailPath}/items/${inputs[index].itemId}/inputs/${inputs[index].id}/answer`)
        .set('Cookie', cookie)
        .send({ revisionId, ...edit });
    const firstEdit = {
      value: inputs[0].choices[1].id,
      clientEventId: randomUUID(),
      expectedRevision: 0,
    };
    await save(0, firstEdit, outsider.cookie).expect(404);
    await save(0, firstEdit, tutor.cookie).expect(403);
    await api()
      .put(`${detailPath}/items/${inputs[1].itemId}/inputs/${inputs[0].id}/answer`)
      .set('Cookie', student.cookie)
      .send({ revisionId, ...firstEdit })
      .expect(404);
    await save(0, { ...firstEdit, value: randomUUID() }).expect(400);
    await Promise.all([save(0, firstEdit).expect(200), save(0, firstEdit).expect(200)]);
    await save(0, { ...firstEdit, value: inputs[0].choices[0].id }).expect(409);
    await save(1, {
      value: 'My reflection',
      clientEventId: randomUUID(),
      expectedRevision: 0,
    }).expect(200);
    await save(2, { value: '  HEADED  ', clientEventId: randomUUID(), expectedRevision: 0 }).expect(
      200
    );
    await save(3, {
      value: 'I went home.',
      clientEventId: randomUUID(),
      expectedRevision: 0,
    }).expect(200);
    const stored = await api().get(detailPath).set('Cookie', student.cookie).expect(200);
    expect(stored.body.work.inputs.map((item: { revision: number }) => item.revision)).toEqual([
      1, 1, 1, 1,
    ]);
    await submit([1, 0, 1, 1]).expect(409);
    const submission = await submit([1, 1, 1, 1]).expect(200);
    expect(submission.body).toMatchObject({
      status: 'submitted',
      submittedLate: false,
      work: { editable: false },
    });
    expect(submission.body.feedback).toEqual({
      revisionId,
      inputs: expect.arrayContaining([
        {
          itemId: inputs[0].itemId,
          inputId: inputs[0].id,
          answerRevision: 1,
          outcome: 'correct',
          solutions: ['Two'],
          comments: [],
        },
        {
          itemId: inputs[1].itemId,
          inputId: inputs[1].id,
          answerRevision: 1,
          outcome: 'awaiting_review',
          solutions: [],
          comments: [],
        },
        {
          itemId: inputs[2].itemId,
          inputId: inputs[2].id,
          answerRevision: 1,
          outcome: 'correct',
          solutions: ['went', 'headed'],
          comments: [],
        },
      ]),
    });
    await submit([1, 1, 1, 1]).expect(200, submission.body);
    expect(
      (await api().get(detailPath).set('Cookie', tutor.cookie).expect(200)).body.feedback
    ).toEqual(submission.body.feedback);
    await submit([0, 1, 1, 1]).expect(409);
    await save(0, firstEdit).expect(200);
    await save(0, { ...firstEdit, clientEventId: randomUUID(), expectedRevision: 1 }).expect(409);
    expect(
      (await api().get(detailPath).set('Cookie', tutor.cookie).expect(200)).body.work.inputs[1]
        .value
    ).toBe('My reflection');

    const commentId = randomUUID();
    const comment = { revisionId, expectedRevision: 1, comment: 'Try adding a specific example.' };
    const review = (index: number, eventId = commentId, payload = comment, cookie = tutor.cookie) =>
      api()
        .put(
          `${detailPath}/items/${inputs[index].itemId}/inputs/${inputs[index].id}/comments/${eventId}`
        )
        .set('Cookie', cookie)
        .send(payload);
    await review(1, commentId, comment, student.cookie).expect(403);
    await review(0).expect(404);
    await review(1, commentId, { ...comment, expectedRevision: 2 }).expect(404);
    const [reviewed] = await Promise.all([review(1).expect(200), review(1).expect(200)]);
    expect(reviewed.body.status).toBe('submitted');
    const written = (feedback: typeof reviewed.body.feedback) =>
      feedback.inputs.find((field: { inputId: string }) => field.inputId === inputs[1].id);
    expect(written(reviewed.body.feedback).comments).toEqual([
      { id: commentId, comment: comment.comment, createdAt: expect.any(String) },
    ]);
    await review(1, commentId, { ...comment, comment: 'Changed message' }).expect(409);
    await review(3).expect(409);
    const completed = await review(3, randomUUID()).expect(200);
    expect(completed.body.status).toBe('reviewed');
    const followup = await review(1, randomUUID(), {
      ...comment,
      comment: 'Good use of the past tense.',
    }).expect(200);
    expect(written(followup.body.feedback).comments).toHaveLength(2);
    const studentReview = await api().get(detailPath).set('Cookie', student.cookie).expect(200);
    expect(studentReview.body.feedback).toEqual(followup.body.feedback);
    expect(studentReview.body.canReview).toBe(false);

    const lateId = randomUUID();
    await db.query(
      "INSERT INTO homework_assignments(id,tutor_student_id,title,due_at) VALUES($1,$2,'Late task',now()-interval '1 day')",
      [lateId, link.id]
    );
    await db.query(
      'INSERT INTO homework_items(assignment_id,task_version_id,position) VALUES($1,$2,1)',
      [lateId, second.versionId]
    );
    const {
      rows: [lateRevision],
    } = await db.query(
      'INSERT INTO homework_revisions(assignment_id,revision_no) VALUES($1,1) RETURNING id',
      [lateId]
    );
    const latePath = `/api/homework/${lateId}`;
    const overdue = await api().get(latePath).set('Cookie', student.cookie).expect(200);
    expect(overdue.body).toMatchObject({ status: 'overdue', submittedLate: false });
    const lateInput = overdue.body.work.inputs[0];
    await api()
      .put(`${latePath}/items/${lateInput.itemId}/inputs/${lateInput.id}/answer`)
      .set('Cookie', student.cookie)
      .send({ ...firstEdit, value: inputs[0].choices[0].id, revisionId: lateRevision.id })
      .expect(200);
    const late = await api()
      .post(`${latePath}/submit`)
      .set('Cookie', student.cookie)
      .send({ revisionId: lateRevision.id, expectedRevisions: [1] })
      .expect(200);
    expect(late.body).toMatchObject({
      status: 'reviewed',
      submittedLate: true,
      feedback: { inputs: [{ outcome: 'incorrect', solutions: ['Two'] }] },
      work: { editable: false },
    });
    await db.query('UPDATE tutor_students SET ended_at=now() WHERE id=$1', [link.id]);
    await assign({ ...input, id: randomUUID() }).expect(404);
    await assign(input).expect(201);
    const historical = await api().get(detailPath).set('Cookie', student.cookie).expect(200);
    expect(historical.body.feedback).toEqual(followup.body.feedback);
    await review(1, randomUUID()).expect(404);
    const tutorHistory = await review(1).expect(200);
    expect(tutorHistory.body.canReview).toBe(false);
    await api().get(detailPath).set('Cookie', outsider.cookie).expect(404);
    await api().get('/api/homework').set('Cookie', tutor.cookie).expect(200);
  }, 30_000);
});
