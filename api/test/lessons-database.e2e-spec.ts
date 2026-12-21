import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.js';
import { LessonImageStorage, maxImageBytes } from '../src/lessons/application/lesson-images.js';
import { MediaRooms } from '../src/lessons/application/session-media.js';
import { Schedule } from '../src/lessons/application/schedule.js';
import { PostgresSchedule } from '../src/lessons/infrastructure/postgres-schedule.js';
import type { LessonItem } from '../src/lessons/application/lessons.js';

class MemoryImages implements LessonImageStorage {
  readonly files = new Map<string, Uint8Array>();
  async put(key: string, data: Uint8Array) {
    this.files.set(key, data);
  }
  async get(key: string) {
    const data = this.files.get(key);
    if (!data) return undefined;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(data);
        controller.close();
      },
    });
  }
  async delete(key: string) {
    this.files.delete(key);
  }
}

class MemoryMedia extends MediaRooms {
  beforeIssue?: () => Promise<void>;
  beforeClose?: () => Promise<void>;
  closed: { sessionId: string; identities: readonly string[] }[] = [];

  async issue(sessionId: string, identity: string) {
    await this.beforeIssue?.();
    return { serverUrl: 'wss://media.example.test', token: `${sessionId}:${identity}` };
  }

  async close(sessionId: string, identities: readonly string[]) {
    await this.beforeClose?.();
    this.closed.push({ sessionId, identities });
  }
}

const url = process.env.AUTH_TEST_DATABASE_URL;
const databaseDescribe = url ? describe : describe.skip;

databaseDescribe('US07 reusable lessons', () => {
  let app: INestApplication;
  let db: pg.Client;
  let png: Buffer;
  const storage = new MemoryImages();
  const media = new MemoryMedia();
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#15803d' } })
      .png()
      .toBuffer();
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query('DELETE FROM private.auth_rate_limits');
    app = await startApi();
  });

  async function startApi(listener?: string) {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          DATABASE_URL: url,
          DATABASE_URL_UNPOOLED: listener,
          SESSION_SECRET: 'isolated-postgres-lesson-test-secret',
          CLIENT_ORIGIN: 'http://localhost:3000',
          NODE_ENV: 'test',
        })
      )
      .overrideProvider(LessonImageStorage)
      .useValue(storage)
      .overrideProvider(MediaRooms)
      .useValue(media)
      .compile();
    const instance = module.createNestApplication({ logger: false });
    configureApp(instance);
    await instance.listen(0, '127.0.0.1');
    return instance;
  }

  afterAll(async () => {
    await app?.close();
    await db?.end();
  });

  async function register(role: 'TUTOR' | 'STUDENT') {
    const result = await api()
      .post('/api/auth/register')
      .send({
        name: 'Alex',
        lastname: 'Rivera',
        email: `lesson.${randomUUID()}@example.test`,
        password: 'abcde',
        role,
      })
      .expect(201);
    return {
      id: result.body.user.id as string,
      cookie: result.headers['set-cookie'][0].split(';')[0] as string,
    };
  }

  const taskInput = {
    type: 'written_response',
    title: 'Reflection',
    prompt: 'How was your weekend?',
  };

  async function createTask(cookie: string) {
    return (await api().post('/api/tasks').set('Cookie', cookie).send(taskInput).expect(201)).body;
  }

  async function uploadImage(cookie: string) {
    return (
      await api()
        .post('/api/lessons/images')
        .set('Cookie', cookie)
        .attach('file', png, { filename: 'lesson.png', contentType: 'image/png' })
        .expect(201)
    ).body.id as string;
  }

  it('validates bytes and limits, supports all image formats, and checks ownership before reading the blob', async () => {
    const tutor = await register('TUTOR');
    const other = await register('TUTOR');
    const student = await register('STUDENT');
    await api().post('/api/lessons/images').attach('file', png, 'lesson.png').expect(401);
    await api()
      .post('/api/lessons/images')
      .set('Cookie', student.cookie)
      .attach('file', png, 'lesson.png')
      .expect(403);
    await api()
      .post('/api/lessons/images')
      .set('Cookie', tutor.cookie)
      .attach('file', Buffer.from('not a picture'), 'lesson.png')
      .expect(400);
    await api()
      .post('/api/lessons/images')
      .set('Cookie', tutor.cookie)
      .attach('file', Buffer.alloc(maxImageBytes + 1), 'large.png')
      .expect(413);

    const jpeg = await sharp(png).jpeg().toBuffer();
    const webp = await sharp(png).webp().toBuffer();
    for (const { data, suffix, mime } of [
      { data: png, suffix: 'png', mime: 'image/png' },
      { data: jpeg, suffix: 'jpeg', mime: 'image/jpeg' },
      { data: webp, suffix: 'webp', mime: 'image/webp' },
    ]) {
      const result = await api()
        .post('/api/lessons/images')
        .set('Cookie', tutor.cookie)
        .attach('file', data, `lesson.${suffix}`)
        .expect(201);
      expect(result.body).toEqual({ id: expect.any(String) });
      const path = `/api/lessons/images/${result.body.id}`;
      await api().get(path).set('Cookie', other.cookie).expect(404);
      await api().get(path).set('Cookie', student.cookie).expect(403);
      const image = await api()
        .get(path)
        .set('Cookie', tutor.cookie)
        .expect(200)
        .expect('Content-Type', mime)
        .expect('Cache-Control', 'private, no-store');
      expect(image.body).toEqual(data);
      const {
        rows: [asset],
      } = await db.query('SELECT object_key,media_type,byte_size FROM assets WHERE id=$1', [
        result.body.id,
      ]);
      expect(asset.object_key).toMatch(/^lesson-images\//);
      expect(asset.media_type).toBe(mime);
      expect(Number(asset.byte_size)).toBe(data.length);
      expect(storage.files.get(asset.object_key)).toEqual(data);
    }
  });

  it('reopens mixed blocks in order and rejects foreign attachments, malformed links and stale edits', async () => {
    const tutor = await register('TUTOR');
    const other = await register('TUTOR');
    const student = await register('STUDENT');
    const task = await createTask(tutor.cookie);
    const otherTask = await createTask(other.cookie);
    const ownedImage = await uploadImage(tutor.cookie);
    const otherImage = await uploadImage(other.cookie);
    const items: LessonItem[] = [
      { kind: 'text', text: 'Describe your weekend.' },
      { kind: 'image', assetId: ownedImage },
      { kind: 'task', taskVersionId: task.versionId },
      { kind: 'link', url: 'https://example.test/grammar' },
    ];
    const input = { title: 'Weekend practice', items };
    const create = (body: object, cookie = tutor.cookie) =>
      api().post('/api/lessons').set('Cookie', cookie).send(body);
    await api().get('/api/lessons').expect(401);
    await create(input, student.cookie).expect(403);
    const {
      rows: [draft],
    } = await db.query(
      "INSERT INTO task_versions(task_id,version_no,type_code,title,prompt) VALUES($1,2,'written_response','Draft','Prompt') RETURNING id",
      [task.id]
    );
    for (const invalid of [
      [],
      [{ kind: 'task', taskVersionId: draft.id }],
      [{ kind: 'task', taskVersionId: otherTask.versionId }],
      [{ kind: 'image', assetId: otherImage }],
      [{ kind: 'link', url: 'javascript:alert(0)' }],
      [{ kind: 'document', assetId: ownedImage }],
    ]) {
      await create({ ...input, items: invalid }).expect(400);
    }
    expect((await db.query('SELECT id FROM lessons WHERE owner_id=$1', [tutor.id])).rowCount).toBe(
      0
    );
    const { body: lesson } = await create(input).expect(201);
    expect(lesson).toMatchObject({ ...input, version: 1 });
    const path = `/api/lessons/${lesson.id}`;
    await api().get(path).set('Cookie', tutor.cookie).expect(200, lesson);
    await api().get(path).set('Cookie', other.cookie).expect(404);
    await api().get('/api/lessons').set('Cookie', other.cookie).expect(200, []);
    await api().get(`/api/lessons/tasks/${task.versionId}`).set('Cookie', other.cookie).expect(404);
    const preview = await api()
      .get(`/api/lessons/tasks/${task.versionId}`)
      .set('Cookie', tutor.cookie)
      .expect(200);
    expect(preview.body).toEqual({
      title: taskInput.title,
      prompt: taskInput.prompt,
      version: 1,
      type: 'written_response',
      passage: null,
      choices: [],
      latest: { versionId: task.versionId, version: 1, title: taskInput.title },
    });
    const otherFormats = [
      {
        input: {
          type: 'single_choice',
          title: 'Past tense',
          prompt: 'Select the verb.',
          choices: ['Walked', 'Walk'],
          correctChoiceIndex: 0,
        },
        preview: { passage: null, choices: ['Walked', 'Walk'] },
      },
      {
        input: {
          type: 'fill_blanks',
          title: 'Past tense blanks',
          prompt: 'Complete the sentence.',
          passage: 'Yesterday I [1] home.',
          blanks: [['walked']],
        },
        preview: { passage: 'Yesterday I [1] home.', choices: [] },
      },
    ];
    for (const { input, preview: content } of otherFormats) {
      const { body: published } = await api()
        .post('/api/tasks')
        .set('Cookie', tutor.cookie)
        .send(input)
        .expect(201);
      await api()
        .get(`/api/lessons/tasks/${published.versionId}`)
        .set('Cookie', tutor.cookie)
        .expect(200, {
          type: input.type,
          title: input.title,
          prompt: input.prompt,
          version: 1,
          ...content,
          latest: { versionId: published.versionId, version: 1, title: input.title },
        });
    }
    const { body: latestTask } = await api()
      .put(`/api/tasks/${task.id}`)
      .set('Cookie', tutor.cookie)
      .send({ ...taskInput, prompt: 'New prompt.', expectedVersion: 1 })
      .expect(200);
    await api()
      .get(`/api/lessons/tasks/${task.versionId}`)
      .set('Cookie', tutor.cookie)
      .expect(200, {
        ...preview.body,
        latest: {
          versionId: latestTask.versionId,
          version: latestTask.version,
          title: taskInput.title,
        },
      });

    await create({ title: 'New', items: [{ kind: 'task', taskVersionId: task.versionId }] }).expect(
      409
    );
    const { body: fresh } = await create({
      title: 'New',
      items: [{ kind: 'task', taskVersionId: latestTask.versionId }],
    }).expect(201);
    const reordered = [...lesson.items].reverse();
    const retained = reordered.find((item: LessonItem) => item.kind === 'task');
    for (const invalid of [[retained, retained], [fresh.items[0]]]) {
      await api()
        .put(path)
        .set('Cookie', tutor.cookie)
        .send({ title: lesson.title, items: invalid, expectedVersion: 1 })
        .expect(400);
    }
    const edit = (cookie = tutor.cookie) =>
      api()
        .put(path)
        .set('Cookie', cookie)
        .send({ title: 'Weekend practice updated', items: reordered, expectedVersion: 1 });
    await edit(other.cookie).expect(404);
    const results = await Promise.all([edit(), edit()]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const updated = results.find(({ status }) => status === 200)!.body;
    expect(updated.version).toBe(2);
    expect(
      updated.items.map((item: LessonItem) =>
        item.kind === 'task' ? { kind: item.kind, taskVersionId: item.taskVersionId } : item
      )
    ).toEqual([...items].reverse());
    await api().get(path).set('Cookie', tutor.cookie).expect(200, updated);
    const { rows } = await db.query(
      'SELECT kind_code FROM lesson_items WHERE lesson_version_id=$1 ORDER BY position',
      [lesson.versionId]
    );
    expect(rows.map(({ kind_code }) => kind_code)).toEqual(items.map(({ kind }) => kind));
  });

  it('closes two reused sessions through the tutor API and preserves independent answers', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const task = await createTask(tutor.cookie);
    const assetId = await uploadImage(tutor.cookie);
    const { body: lesson } = await api()
      .post('/api/lessons')
      .set('Cookie', tutor.cookie)
      .send({
        title: 'Reflection',
        items: [
          { kind: 'task', taskVersionId: task.versionId },
          { kind: 'image', assetId },
          { kind: 'text', text: 'Unrevealed material' },
        ],
      })
      .expect(201);
    const {
      rows: [link],
    } = await db.query(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutor.id, student.id]
    );
    const other = await register('TUTOR');
    async function writeInSession(text: string) {
      const {
        rows: [session],
      } = await db.query(
        "INSERT INTO sessions(tutor_student_id,planned_lesson_id,scheduled_start,duration_minutes) VALUES($1,$2,now()-interval '2 hours',60) RETURNING id",
        [link.id, lesson.id]
      );
      const url = `/api/sessions/${session.id}`;
      await api().get(`${url}/content-version`).set('Cookie', other.cookie).expect(404);
      await api().post(`${url}/start`).set('Cookie', student.cookie).expect(403);
      await api().post(`${url}/start`).set('Cookie', other.cookie).expect(404);
      await api()
        .post(`${url}/end`)
        .set('Cookie', tutor.cookie)
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe('session_end_conflict'));
      await api()
        .get(`${url}/entry`)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect(({ body }) => expect(body.state).toBe('scheduled'));
      const recovery = `${url}/classroom-state`;
      await api().get(recovery).expect(401);
      await api().get(recovery).set('Cookie', other.cookie).expect(404);
      await api()
        .get(recovery)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect(({ body }) => expect(body).toMatchObject({ state: 'scheduled', items: [] }));
      const start = () => api().post(`${url}/start`).set('Cookie', tutor.cookie).expect(200);
      const [first, duplicate] = await Promise.all([start(), start()]);
      expect(first.body).toEqual(duplicate.body);
      expect(first.body).toMatchObject({ state: 'active', version: { id: lesson.versionId } });
      await api()
        .get(`${url}/entry`)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect(({ body }) => expect(body.state).toBe('active'));
      await api().post(`${url}/end`).set('Cookie', student.cookie).expect(403);
      await api().post(`${url}/end`).set('Cookie', other.cookie).expect(404);
      const {
        rows: [item],
      } = await db.query(
        `INSERT INTO session_items(session_id,lesson_item_id) SELECT $1,id FROM lesson_items WHERE lesson_version_id=$2 AND kind_code='task' RETURNING id`,
        [session.id, lesson.versionId]
      );
      await db.query('INSERT INTO session_active_items(session_id,session_item_id) VALUES($1,$2)', [
        session.id,
        item.id,
      ]);
      const {
        rows: [response],
      } = await db.query(
        'INSERT INTO responses(input_id,session_item_id) SELECT id,$1 FROM task_inputs WHERE task_version_id=$2 RETURNING id',
        [item.id, task.versionId]
      );
      const {
        rows: [firstAnswer, latestAnswer],
      } = await db.query(
        "INSERT INTO response_revisions(response_id,revision_no,client_event_id,text_value) VALUES($1,1,$2,'Earlier revision'),($1,2,$3,$4) RETURNING id",
        [response.id, randomUUID(), randomUUID(), text]
      );
      await db.query(
        "INSERT INTO live_feedback_comments(response_revision_id,comment,released_at) VALUES($1,'Released on revision one',now()),($2,'Private draft',NULL)",
        [firstAnswer.id, latestAnswer.id]
      );
      const {
        rows: [image],
      } = await db.query(
        `INSERT INTO session_items(session_id,lesson_item_id)
         SELECT $1,id FROM lesson_items WHERE lesson_version_id=$2 AND kind_code='image' RETURNING id`,
        [session.id, lesson.versionId]
      );
      const imagePath = `${recovery}/items/${image.id}/image`;
      const expectedItem = {
        id: item.id,
        answers: [{ text, revision: 2, correctness: null }],
        feedback: [{ revision: 1, comment: 'Released on revision one' }],
      };
      for (const participant of [student, tutor]) {
        const result = await api()
          .get(recovery)
          .set('Cookie', participant.cookie)
          .expect(200)
          .expect('Cache-Control', 'private, no-store');
        expect(result.body).toMatchObject({
          state: 'active',
          version: { id: lesson.versionId, activityCount: participant === student ? null : 3 },
          items: [
            { ...expectedItem, active: true },
            { id: image.id, hasImage: true },
          ],
        });
        expect(result.text).not.toMatch(/Private draft|Earlier revision|objectKey/);
        if (participant === student) {
          expect(result.body).not.toHaveProperty('queue');
          expect(result.text).not.toContain('Unrevealed material');
        } else {
          expect(result.body.queue).toContainEqual(
            expect.objectContaining({ title: 'Unrevealed material', revealed: false })
          );
        }
      }
      await api()
        .get(imagePath)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect('Content-Type', /image\/png/u);
      await api().get(imagePath).set('Cookie', other.cookie).expect(404);
      await api()
        .get(`${recovery}/items/${item.id}/image`)
        .set('Cookie', student.cookie)
        .expect(404);
      const end = () => api().post(`${url}/end`).set('Cookie', tutor.cookie).expect(200);
      const [ended, retried] = await Promise.all([end(), end()]);
      expect(ended.body).toEqual(retried.body);
      expect(ended.body).toMatchObject({ state: 'ended', version: { id: lesson.versionId } });
      await api()
        .get(`${url}/entry`)
        .set('Cookie', student.cookie)
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe('schedule_closed'));
      await api()
        .get(url)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect(({ body }) => expect(body).toMatchObject({ state: 'ended', canJoin: false }));
      await api().get(url).set('Cookie', other.cookie).expect(404);
      await api()
        .get(recovery)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            state: 'ended',
            items: [
              { ...expectedItem, active: false },
              { id: image.id, active: false },
            ],
          })
        );
      await api().get(imagePath).set('Cookie', student.cookie).expect(200);
      await expect(
        db.query(
          "INSERT INTO response_revisions(response_id,revision_no,client_event_id,text_value) VALUES($1,3,$2,'late')",
          [response.id, randomUUID()]
        )
      ).rejects.toMatchObject({ code: '23514', constraint: 'active_session_required' });
      const active = await db.query('SELECT 1 FROM session_active_items WHERE session_id=$1', [
        session.id,
      ]);
      expect(active.rowCount).toBe(0);
      return { id: session.id, text, imageId: image.id };
    }
    const first = await writeInSession('First answer');
    const second = await writeInSession('Second answer');
    await api()
      .get(`/api/sessions/${first.id}/classroom-state/items/${second.imageId}/image`)
      .set('Cookie', student.cookie)
      .expect(404);
    await api()
      .put(`/api/lessons/${lesson.id}`)
      .set('Cookie', tutor.cookie)
      .send({ title: 'Edited later', items: lesson.items, expectedVersion: 1 })
      .expect(200);
    for (const session of [first, second]) {
      await api()
        .get(`/api/sessions/${session.id}/content-version`)
        .set('Cookie', tutor.cookie)
        .expect(200, {
          id: session.id,
          state: 'ended',
          version: { id: lesson.versionId, number: 1, title: 'Reflection', activityCount: 3 },
        });
      await api().post(`/api/sessions/${session.id}/start`).set('Cookie', tutor.cookie).expect(409);
    }
    const { rows } = await db.query(
      `SELECT si.session_id,c.lesson_version_id,lr.text_value
       FROM latest_responses lr JOIN session_items si ON si.id=lr.session_item_id
       JOIN session_content c ON c.session_id=si.session_id WHERE si.session_id=ANY($1::uuid[])`,
      [[first.id, second.id]]
    );
    expect(rows).toHaveLength(2);
    for (const { id, text } of [first, second]) {
      expect(rows).toContainEqual({
        session_id: id,
        lesson_version_id: lesson.versionId,
        text_value: text,
      });
    }
  });
  it('waits for concurrent publication before pinning and preserves old homework task references', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const task = await createTask(tutor.cookie);
    const { body: lesson } = await api()
      .post('/api/lessons')
      .set('Cookie', tutor.cookie)
      .send({ title: 'Before publication', items: [{ kind: 'text', text: 'Before' }] })
      .expect(201);
    const {
      rows: [link],
    } = await db.query(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutor.id, student.id]
    );
    const {
      rows: [session],
    } = await db.query(
      'INSERT INTO sessions(tutor_student_id,planned_lesson_id,scheduled_start,duration_minutes) VALUES($1,$2,now(),60) RETURNING id',
      [link.id, lesson.id]
    );
    const path = `/api/sessions/${session.id}`;
    await api()
      .get(`${path}/content-version`)
      .set('Cookie', tutor.cookie)
      .expect(200, {
        id: session.id,
        state: 'scheduled',
        version: { id: lesson.versionId, number: 1, title: lesson.title, activityCount: 1 },
      });

    async function assign(version: string) {
      const {
        rows: [assignment],
      } = await db.query(
        "INSERT INTO homework_assignments(tutor_student_id,title) VALUES($1,'Practice') RETURNING id",
        [link.id]
      );
      await db.query(
        'INSERT INTO homework_items(assignment_id,position,task_version_id) VALUES($1,1,$2)',
        [assignment.id, version]
      );
      await db.query('INSERT INTO homework_revisions(assignment_id,revision_no) VALUES($1,1)', [
        assignment.id,
      ]);
      return assignment.id;
    }
    const oldAssignment = await assign(task.versionId);
    const { body: updatedTask } = await api()
      .put(`/api/tasks/${task.id}`)
      .set('Cookie', tutor.cookie)
      .send({ ...taskInput, prompt: 'Updated prompt', expectedVersion: 1 })
      .expect(200);
    const newAssignment = await assign(updatedTask.versionId);
    for (const [id, versionId] of [
      [oldAssignment, task.versionId],
      [newAssignment, updatedTask.versionId],
    ]) {
      const { rows } = await db.query(
        'SELECT task_version_id FROM homework_items WHERE assignment_id=$1',
        [id]
      );
      expect(rows).toEqual([{ task_version_id: versionId }]);
    }

    await db.query('BEGIN');
    let start: Promise<request.Response> | undefined;
    let publishedId: string | undefined;
    try {
      await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [tutor.id]);
      await db.query('SELECT id FROM lessons WHERE id=$1 FOR UPDATE', [lesson.id]);
      const {
        rows: [prepared],
      } = await db.query(
        "INSERT INTO lesson_versions(lesson_id,version_no,title) VALUES($1,2,'After publication') RETURNING id",
        [lesson.id]
      );
      publishedId = prepared.id;
      await db.query(
        "INSERT INTO lesson_items(lesson_version_id,position,kind_code,text_content) VALUES($1,1,'text','After')",
        [publishedId]
      );
      await db.query('UPDATE lesson_versions SET published_at=now() WHERE id=$1', [publishedId]);
      start = api()
        .post(`${path}/start`)
        .set('Cookie', tutor.cookie)
        .then((result) => result);
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        await db.query('SELECT pg_stat_clear_snapshot()');
        const {
          rows: [activity],
        } = await db.query(
          'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS waiting'
        );
        waiting = activity.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
    } finally {
      await db.query('COMMIT');
      await start;
    }
    expect(await start).toMatchObject({
      status: 200,
      body: { state: 'active', version: { id: publishedId, number: 2 } },
    });
    await api()
      .put(`/api/lessons/${lesson.id}`)
      .set('Cookie', tutor.cookie)
      .send({ title: 'After Start', items: [{ kind: 'text', text: 'Edited' }], expectedVersion: 2 })
      .expect(200);
    const after = await api()
      .get(`${path}/content-version`)
      .set('Cookie', tutor.cookie)
      .expect(200);
    expect(after.body).toEqual((await start)?.body);
    await expect(
      db.query('UPDATE homework_items SET task_version_id=$1 WHERE assignment_id=$2', [
        updatedTask.versionId,
        oldAssignment,
      ])
    ).rejects.toMatchObject({ code: '23514' });
  });
  it('schedules once per submission, allows overlaps and scopes student entry', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const stranger = await register('STUDENT');
    const otherTutor = await register('TUTOR');
    const createLesson = async (cookie: string) =>
      (
        await api()
          .post('/api/lessons')
          .set('Cookie', cookie)
          .send({ title: 'Version one', items: [{ kind: 'text', text: 'Practice' }] })
          .expect(201)
      ).body;
    const lesson = await createLesson(tutor.cookie);
    const foreign = await createLesson(otherTutor.cookie);
    const {
      rows: [link],
    } = await db.query(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutor.id, student.id]
    );
    const input = {
      id: randomUUID(),
      connectionId: link.id,
      lessonId: lesson.id,
      scheduledStart: '2099-11-27T15:00:00+01:00',
      durationMinutes: 45,
    };
    const create = (body = input, cookie = tutor.cookie) =>
      api().post('/api/sessions').set('Cookie', cookie).send(body);
    await create(input, student.cookie).expect(403);
    await create({ ...input, durationMinutes: 0 }).expect(400);
    await create({ ...input, scheduledStart: '2099-11-27T15:00:00' }).expect(400);
    await create({ ...input, lessonId: foreign.id }).expect(404);
    await create(input, otherTutor.cookie).expect(404);
    const [booked, retry] = await Promise.all([create().expect(201), create().expect(201)]);
    expect(booked.body).toEqual(retry.body);
    expect(booked.body).toMatchObject({
      id: input.id,
      state: 'scheduled',
      scheduledStart: '2099-11-27T14:00:00.000Z',
      canJoin: false,
    });
    await create({ ...input, durationMinutes: 60 }).expect(409);
    const overlap = randomUUID();
    await create({ ...input, id: overlap }).expect(201);
    const path = `/api/sessions/${input.id}`;
    for (const actor of [tutor, student]) {
      const { body } = await api().get('/api/sessions').set('Cookie', actor.cookie).expect(200);
      expect(body.sessions.map((row: { id: string }) => row.id).sort()).toEqual(
        [input.id, overlap].sort()
      );
      expect(body.sessions).toContainEqual(
        expect.objectContaining({ id: input.id, state: 'scheduled', canJoin: false })
      );
      await api().get(path).set('Cookie', actor.cookie).expect(200);
    }
    await api()
      .get('/api/sessions')
      .set('Cookie', stranger.cookie)
      .expect(200)
      .expect(({ body }) => expect(body.sessions).toEqual([]));
    await api().get(path).set('Cookie', stranger.cookie).expect(404);
    await api().get(`${path}/entry`).set('Cookie', stranger.cookie).expect(404);
    await api()
      .get(`${path}/entry`)
      .set('Cookie', student.cookie)
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('schedule_early'));
    await api().get(`${path}/entry`).set('Cookie', tutor.cookie).expect(403);

    const { rows: notifications } = await db.query(
      'SELECT session_id FROM lesson_notifications WHERE session_id=ANY($1::uuid[])',
      [[input.id, overlap]]
    );
    expect(notifications.map(({ session_id }) => session_id).sort()).toEqual(
      [input.id, overlap].sort()
    );
    const { rows: pins } = await db.query(
      'SELECT session_id FROM session_content WHERE session_id=$1',
      [input.id]
    );
    expect(pins).toEqual([]);

    const pool = new pg.Pool({ connectionString: url });
    try {
      const actor = {
        id: student.id,
        role: 'STUDENT' as const,
        name: 'Alex',
        lastname: 'Rivera',
        email: 'known@example.test',
      };
      let now = new Date('2099-11-27T13:59:59.999Z');
      const schedule = new Schedule(new PostgresSchedule(pool), () => now);
      await expect(schedule.studentEntry(actor, input.id)).rejects.toMatchObject({
        code: 'schedule_early',
      });
      now = new Date('2099-11-27T14:00:00.000Z');
      await expect(schedule.studentEntry(actor, input.id)).resolves.toMatchObject({
        canJoin: true,
        state: 'scheduled',
      });

      const { body: edited } = await api()
        .put(`/api/lessons/${lesson.id}`)
        .set('Cookie', tutor.cookie)
        .send({ title: 'Version two', items: lesson.items, expectedVersion: 1 })
        .expect(200);
      const { body: started } = await api()
        .post(`${path}/start`)
        .set('Cookie', tutor.cookie)
        .expect(200);
      expect(started.version.id).toBe(edited.versionId);
      const { body: dashboard } = await api()
        .get('/api/sessions')
        .set('Cookie', student.cookie)
        .expect(200);
      expect(Date.parse(dashboard.serverNow)).toBeLessThan(Date.parse(input.scheduledStart));
      expect(dashboard.sessions).toContainEqual(
        expect.objectContaining({ id: input.id, state: 'active', canJoin: true })
      );
      await api()
        .get(`${path}/entry`)
        .set('Cookie', student.cookie)
        .expect(200)
        .expect(({ body }) => expect(body).toMatchObject({ state: 'active', canJoin: true }));
      await api().get(`${path}/entry`).set('Cookie', stranger.cookie).expect(404);
      await expect(schedule.studentEntry(actor, input.id)).resolves.toMatchObject({
        title: 'Version two',
        canJoin: true,
        state: 'active',
      });
      await api().get('/api/sessions/history').set('Cookie', student.cookie).expect(200, []);
      await db.query('SELECT public.end_session($1)', [input.id]);
      await expect(schedule.studentEntry(actor, input.id)).rejects.toMatchObject({
        code: 'schedule_closed',
      });
      await db.query("UPDATE sessions SET state_code='cancelled' WHERE id=$1", [overlap]);
      await api().post(`/api/sessions/${overlap}/end`).set('Cookie', tutor.cookie).expect(409);
      await expect(schedule.studentEntry(actor, overlap)).rejects.toMatchObject({
        code: 'schedule_closed',
      });
      await db.query('UPDATE tutor_students SET ended_at=now() WHERE id=$1', [link.id]);
      await create({ ...input, id: randomUUID() }).expect(404);
      await api().get('/api/sessions/history').expect(401);
      for (const original of [student, tutor]) {
        const { body, headers } = await api()
          .get('/api/sessions/history')
          .set('Cookie', original.cookie)
          .expect(200);
        expect(headers['cache-control']).toBe('private, no-store');
        expect(body).toEqual([
          {
            id: overlap,
            state: 'cancelled',
            title: 'Lesson',
            participantName: expect.any(String),
            scheduledStart: booked.body.scheduledStart,
            closedAt: expect.any(String),
          },
          {
            id: input.id,
            state: 'ended',
            title: 'Version two',
            participantName: expect.any(String),
            scheduledStart: booked.body.scheduledStart,
            closedAt: expect.any(String),
          },
        ]);
        await api()
          .get(`${path}/classroom-state`)
          .set('Cookie', original.cookie)
          .expect(200)
          .expect(({ body }) =>
            expect(body).toMatchObject({ state: 'ended', title: 'Version two' })
          );
        await api()
          .get(`/api/sessions/${overlap}/classroom-state`)
          .set('Cookie', original.cookie)
          .expect(200)
          .expect(({ body }) => expect(body).toMatchObject({ state: 'cancelled', items: [] }));
      }
      await api().get('/api/sessions/history').set('Cookie', stranger.cookie).expect(200, []);
      await api().get(`${path}/classroom-state`).set('Cookie', stranger.cookie).expect(404);
    } finally {
      await pool.end();
    }
  });
  it('isolates active media credentials and serializes issuance against retryable End', async () => {
    const tutor = await register('TUTOR');
    const student = await register('STUDENT');
    const stranger = await register('STUDENT');
    const { body: lesson } = await api()
      .post('/api/lessons')
      .set('Cookie', tutor.cookie)
      .send({ title: 'Conversation', items: [{ kind: 'text', text: 'Speak' }] })
      .expect(201);
    const {
      rows: [link],
    } = await db.query(
      'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
      [tutor.id, student.id]
    );
    const schedule = async () =>
      (
        await api()
          .post('/api/sessions')
          .set('Cookie', tutor.cookie)
          .send({
            id: randomUUID(),
            connectionId: link.id,
            lessonId: lesson.id,
            scheduledStart: '2099-01-01T12:00:00.000Z',
            durationMinutes: 45,
          })
          .expect(201)
      ).body.id as string;
    const id = await schedule();
    const other = await schedule();
    const path = `/api/sessions/${id}`;
    await api().get(`${path}/classroom-state`).set('Cookie', student.cookie).expect(409);
    const credential = (cookie: string, sessionId = id) =>
      api().post(`/api/sessions/${sessionId}/media-token`).set('Cookie', cookie);
    await api().post(`${path}/media-token`).expect(401);
    await credential(stranger.cookie).expect(404);
    await credential(tutor.cookie).expect(409);
    await credential(student.cookie).expect(409);
    await api().post(`${path}/start`).set('Cookie', tutor.cookie).expect(200);
    await api().post(`/api/sessions/${other}/start`).set('Cookie', tutor.cookie).expect(200);
    await credential(stranger.cookie).expect(404);
    await credential(student.cookie)
      .expect('Cache-Control', 'private, no-store')
      .expect(200, {
        serverUrl: 'wss://media.example.test',
        token: `${id}:${student.id}`,
      });
    await credential(tutor.cookie, other).expect(200, {
      serverUrl: 'wss://media.example.test',
      token: `${other}:${tutor.id}`,
    });

    let entered!: () => void;
    let release!: () => void;
    const issuing = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pause = new Promise<void>((resolve) => {
      release = resolve;
    });
    media.beforeIssue = async () => {
      entered();
      await pause;
    };
    let stateAtCleanup: string | undefined;
    media.beforeClose = async () => {
      const {
        rows: [session],
      } = await db.query('SELECT state_code FROM sessions WHERE id=$1', [id]);
      stateAtCleanup = session.state_code;
      throw new Error('Transient media outage');
    };
    const token = credential(tutor.cookie).then((result) => result);
    let ending: Promise<request.Response> | undefined;
    try {
      await issuing;
      ending = api()
        .post(`${path}/end`)
        .set('Cookie', tutor.cookie)
        .then((result) => result);
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        const {
          rows: [activity],
        } = await db.query(
          "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid))>0 AND query LIKE '%SELECT state_code FROM public.sessions%FOR UPDATE%') AS waiting"
        );
        waiting = activity.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
    } finally {
      release();
      await token;
      await ending;
      media.beforeIssue = undefined;
      media.beforeClose = undefined;
    }
    expect(await token).toMatchObject({ status: 200, body: { token: `${id}:${tutor.id}` } });
    expect(await ending).toMatchObject({
      status: 200,
      body: { state: 'ended', mediaCleanup: 'pending' },
    });
    expect(stateAtCleanup).toBe('ended');
    await credential(student.cookie).expect(409);
    await api()
      .post(`${path}/end`)
      .set('Cookie', tutor.cookie)
      .expect(200)
      .expect(({ body }) => expect(body).not.toHaveProperty('mediaCleanup'));
    expect(media.closed).toContainEqual({ sessionId: id, identities: [tutor.id, student.id] });
    await credential(student.cookie, other).expect(200, {
      serverUrl: 'wss://media.example.test',
      token: `${other}:${student.id}`,
    });
  });
  it('switches pinned items atomically and relays confirmed answers only to their tutor across API instances', async () => {
    await db.query('DELETE FROM private.auth_rate_limits');
    const receivingApi = await startApi(url);
    const sockets: Socket[] = [];
    try {
      const socketUrl = await receivingApi.getUrl();
      const connect = async (cookie: string, origin = socketUrl) => {
        const socket = io(`${origin}/classroom`, {
          path: '/api/socket.io',
          transports: ['websocket'],
          extraHeaders: { Cookie: cookie, Origin: 'http://localhost:3000' },
          reconnection: false,
          timeout: 3000,
        });
        sockets.push(socket);
        await new Promise<void>((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('connect_error', reject);
        });
        return socket;
      };
      const prepare = async (includeOtherFormats = false) => {
        const tutor = await register('TUTOR');
        const student = await register('STUDENT');
        const task = await createTask(tutor.cookie);
        const items = [
          { kind: 'task', taskVersionId: task.versionId },
          { kind: 'text', text: 'Material for this lesson' },
        ];
        if (includeOtherFormats) {
          for (const content of [
            {
              type: 'single_choice',
              title: 'Choose one',
              prompt: 'Pick one.',
              choices: ['A', 'B'],
              correctChoiceIndex: 1,
            },
            {
              type: 'fill_blanks',
              title: 'Blanks',
              prompt: 'Complete the sentence.',
              passage: '[1] and [2]',
              blanks: [['apple'], ['pear']],
            },
            {
              type: 'multiple_selection',
              title: 'Choose several',
              prompt: 'Pick every correct answer.',
              options: ['A', 'B', 'C'],
              fields: [{ label: 'Options', keys: [0, 2], accepted: [] }],
            },
            {
              type: 'word_ordering',
              title: 'Build a sentence',
              prompt: 'Put the words in order.',
              options: ['I', 'said', 'I', 'can'],
              fields: [{ label: 'Sentence', keys: [2, 1, 0, 3], accepted: [] }],
            },
          ]) {
            const { body } = await api()
              .post('/api/tasks')
              .set('Cookie', tutor.cookie)
              .send(content)
              .expect(201);
            items.push({ kind: 'task', taskVersionId: body.versionId });
          }
        }
        const { body: lesson } = await api()
          .post('/api/lessons')
          .set('Cookie', tutor.cookie)
          .send({ title: 'Pinned items', items })
          .expect(201);
        const {
          rows: [link],
        } = await db.query(
          'INSERT INTO tutor_students(tutor_id,student_id) VALUES($1,$2) RETURNING id',
          [tutor.id, student.id]
        );
        const id = randomUUID();
        const path = `/api/sessions/${id}`;
        await api()
          .post('/api/sessions')
          .set('Cookie', tutor.cookie)
          .send({
            id,
            lessonId: lesson.id,
            connectionId: link.id,
            scheduledStart: new Date().toISOString(),
            durationMinutes: 45,
          })
          .expect(201);
        const reveal = (lessonItemId: string, expectedRevision: number, cookie = tutor.cookie) =>
          api()
            .put(`${path}/active-item`)
            .set('Cookie', cookie)
            .send({ lessonItemId, expectedRevision });
        const state = (cookie: string) =>
          api().get(`${path}/classroom-state`).set('Cookie', cookie);
        await reveal(randomUUID(), 0).expect(409);
        await api().post(`${path}/start`).set('Cookie', tutor.cookie).expect(200);
        const {
          body: { queue },
        } = await state(tutor.cookie).expect(200);
        const save = (
          itemId: string,
          inputId: string,
          edit: {
            clientEventId: string;
            expectedRevision: number;
            activationRevision: number;
            value: string | string[] | null;
          },
          cookie = student.cookie
        ) =>
          api().put(`${path}/items/${itemId}/answers/${inputId}`).set('Cookie', cookie).send(edit);
        return {
          save,
          queue,
          tutor,
          student,
          reveal,
          state,
          task,
          path,
          id,
          taskItem: queue[0].id as string,
          material: queue[1].id as string,
        };
      };
      const first = await prepare();
      const other = await prepare(true);
      const firstTutor = await connect(first.tutor.cookie);
      let firstStudent = await connect(first.student.cookie, await app.getUrl());
      const otherTutor = await connect(other.tutor.cookie);
      const otherStudent = await connect(other.student.cookie);
      const subscribe = (socket: Socket, sessionId: string) =>
        socket.timeout(4000).emitWithAck('classroom:subscribe', { sessionId });
      type Notice = { sessionId: string; kind: string };

      const nextChange = (socket: Socket) =>
        new Promise<Notice>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Missing classroom notification')), 4000);
          socket.once('classroom:changed', (notice: Notice) => {
            clearTimeout(timer);
            resolve(notice);
          });
        });
      const firstPresence = { sessionId: first.id, kind: 'presence' };
      await expect(subscribe(otherTutor, first.id)).resolves.toEqual({ ok: false });
      await expect(subscribe(firstStudent, other.id)).resolves.toEqual({ ok: false });
      await expect(subscribe(firstTutor, first.id)).resolves.toEqual({ ok: true });
      await expect(subscribe(otherTutor, other.id)).resolves.toEqual({ ok: true });
      const initialPresence = nextChange(firstTutor);
      const otherPresence = nextChange(otherTutor);
      await expect(subscribe(firstStudent, first.id)).resolves.toEqual({ ok: true });
      await expect(subscribe(otherStudent, other.id)).resolves.toEqual({ ok: true });
      await expect(initialPresence).resolves.toEqual(firstPresence);
      await expect(otherPresence).resolves.toEqual({ sessionId: other.id, kind: 'presence' });

      const tutorState = async () => (await first.state(first.tutor.cookie).expect(200)).body;
      expect((await tutorState()).studentPresence).toBe('connected');
      const secondTab = await connect(first.student.cookie);
      await expect(subscribe(secondTab, first.id)).resolves.toEqual({ ok: true });
      await expect(secondTab.timeout(3000).emitWithAck('classroom:presence')).resolves.toEqual({
        ok: true,
      });
      await expect(otherTutor.timeout(3000).emitWithAck('classroom:presence')).resolves.toEqual({
        ok: false,
      });

      const leaseCount = async () =>
        (
          await db.query(
            'SELECT count(*)::int AS count FROM private.classroom_presence WHERE session_id = $1',
            [first.id]
          )
        ).rows[0].count;
      expect(await leaseCount()).toBe(2);
      firstStudent.disconnect();
      for (let attempt = 0; attempt < 30 && (await leaseCount()) !== 1; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      expect(await leaseCount()).toBe(1);
      expect((await tutorState()).studentPresence).toBe('connected');

      const lastTabLeft = nextChange(firstTutor);
      secondTab.disconnect();
      await expect(lastTabLeft).resolves.toEqual(firstPresence);
      expect((await tutorState()).studentPresence).toBe('disconnected');
      const studentReturned = nextChange(firstTutor);
      firstStudent = await connect(first.student.cookie);
      await expect(subscribe(firstStudent, first.id)).resolves.toEqual({ ok: true });
      await expect(studentReturned).resolves.toEqual(firstPresence);
      expect((await tutorState()).studentPresence).toBe('connected');
      const notices = new Map(sockets.map((socket) => [socket, [] as Notice[]]));
      for (const socket of sockets)
        socket.on('classroom:changed', (notice) => notices.get(socket)?.push(notice));
      const beforeReveal = await first.state(first.student.cookie).expect(200);
      expect(beforeReveal.body).not.toHaveProperty('queue');
      expect(beforeReveal.body).not.toHaveProperty('studentPresence');
      expect(beforeReveal.body).not.toHaveProperty('taskProgress');
      expect(await tutorState()).not.toHaveProperty('taskProgress');
      expect(beforeReveal.body.items).toEqual([]);
      await first.reveal(first.taskItem, 0, first.student.cookie).expect(403);
      await first.reveal(first.taskItem, 0, other.tutor.cookie).expect(404);
      await first.reveal(other.taskItem, 0).expect(404);
      const revealNotices = Promise.all([nextChange(firstTutor), nextChange(firstStudent)]);
      await first.reveal(first.taskItem, 0).expect(200, { activationRevision: 1 });
      await expect(revealNotices).resolves.toEqual(
        Array(2).fill({ sessionId: first.id, kind: 'item' })
      );
      await first.reveal(first.taskItem, 0).expect(200, { activationRevision: 1 });
      await first
        .reveal(first.material, 0)
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe('activation_conflict'));
      const { body: visible } = await first.state(first.student.cookie).expect(200);
      expect(visible.items).toHaveLength(1);
      expect(visible.items[0]).toMatchObject({ active: true, answers: [] });

      const [activity] = visible.items;
      const [field] = activity.task.inputs;
      expect(field).toEqual({
        id: expect.any(String),
        label: expect.any(String),
        kind: 'text',
        position: 1,
        choices: [],
      });
      const edit = {
        clientEventId: randomUUID(),
        expectedRevision: 0,
        activationRevision: 1,
        value: 'Confirmed',
      };
      const receipt = { clientEventId: edit.clientEventId, revision: 1, value: edit.value };
      const saveFirst = (answerEdit = edit, cookie = first.student.cookie) =>
        first.save(activity.id, field.id, answerEdit, cookie);
      await saveFirst(edit, first.tutor.cookie).expect(403);
      await saveFirst(edit, other.student.cookie).expect(404);
      await first.save(activity.id, randomUUID(), edit).expect(404);
      await first.save(randomUUID(), field.id, edit).expect(404);
      expect((await tutorState()).taskProgress).toEqual({
        itemId: activity.id,
        answered: 0,
        required: 1,
        percent: 0,
      });
      const answerNotice = nextChange(firstTutor);
      await Promise.all([saveFirst().expect(200, receipt), saveFirst().expect(200, receipt)]);
      await saveFirst({ ...edit, value: 'Different event data' })
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe('answer_event_conflict'));
      await saveFirst({ ...edit, clientEventId: randomUUID() })
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe('answer_conflict'));
      await expect(answerNotice).resolves.toEqual({ sessionId: first.id, kind: 'answer' });
      expect((await tutorState()).taskProgress).toEqual({
        itemId: activity.id,
        answered: 1,
        required: 1,
        percent: 100,
      });
      expect(notices.get(firstStudent)).toEqual([{ sessionId: first.id, kind: 'item' }]);
      expect(notices.get(otherTutor)).toEqual([]);
      expect(notices.get(otherStudent)).toEqual([]);
      const otherNotice = nextChange(otherStudent);
      await other.reveal(other.material, 0).expect(200, { activationRevision: 1 });
      await expect(otherNotice).resolves.toEqual({ sessionId: other.id, kind: 'item' });
      const switchFirst = async (item: string, revision: number) => {
        const change = Promise.all([nextChange(firstTutor), nextChange(firstStudent)]);
        await first.reveal(item, revision).expect(200, { activationRevision: revision + 1 });
        await change;
      };
      await switchFirst(first.material, 1);
      expect(await tutorState()).not.toHaveProperty('taskProgress');
      await switchFirst(first.taskItem, 2);
      await saveFirst().expect(200, receipt);
      await saveFirst({ ...edit, clientEventId: randomUUID(), expectedRevision: 1 })
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe('answer_inactive'));
      const { body: restored } = await first.state(first.tutor.cookie).expect(200);
      expect(restored.items.filter((item: { active: boolean }) => item.active)).toEqual([
        expect.objectContaining({
          answers: [expect.objectContaining({ revision: 1, text: 'Confirmed', correctness: null })],
        }),
      ]);

      const otherTask = Promise.all([nextChange(otherTutor), nextChange(otherStudent)]);
      await other.reveal(other.taskItem, 1).expect(200, { activationRevision: 2 });
      await otherTask;
      const otherState = await other.state(other.student.cookie).expect(200);
      const otherActivity = otherState.body.items.find((item: { active: boolean }) => item.active);
      const rooms = [
        {
          ...first,
          startRevision: 3,
          lastAnswer: 1,
          currentActivity: activity,
          tutorSocket: firstTutor,
          studentSocket: firstStudent,
        },
        {
          ...other,
          startRevision: 2,
          lastAnswer: 0,
          currentActivity: otherActivity,
          tutorSocket: otherTutor,
          studentSocket: otherStudent,
        },
      ];
      await Promise.all(
        rooms.map(async (room) => {
          for (let offset = 0; offset < 20; offset++) {
            const change = Promise.all([
              nextChange(room.tutorSocket),
              nextChange(room.studentSocket),
            ]);
            const item = offset % 2 === 0 ? room.material : room.taskItem;
            await room.reveal(item, room.startRevision + offset).expect(200);
            await expect(change).resolves.toEqual(
              Array(2).fill({ sessionId: room.id, kind: 'item' })
            );
          }
          for (let offset = 1; offset <= 20; offset++) {
            const change = nextChange(room.tutorSocket);
            const inputId = room.currentActivity.task.inputs[0].id;
            const update = {
              clientEventId: randomUUID(),
              expectedRevision: room.lastAnswer + offset - 1,
              activationRevision: room.startRevision + 20,
              value: `Confirmed ${offset}`,
            };
            await room.save(room.currentActivity.id, inputId, update).expect(200, {
              clientEventId: update.clientEventId,
              revision: room.lastAnswer + offset,
              value: update.value,
            });
            await expect(change).resolves.toEqual({ sessionId: room.id, kind: 'answer' });
          }
          expect(
            notices
              .get(room.studentSocket)
              ?.every((notice) => notice.sessionId === room.id && notice.kind === 'item')
          ).toBe(true);
        })
      );

      const concurrentEdit = {
        clientEventId: randomUUID(),
        expectedRevision: 20,
        activationRevision: 22,
        value: 'First contender',
      };
      const writes = await Promise.all([
        other.save(otherActivity.id, otherActivity.task.inputs[0].id, concurrentEdit),
        other.save(otherActivity.id, otherActivity.task.inputs[0].id, {
          ...concurrentEdit,
          clientEventId: randomUUID(),
          value: 'Second contender',
        }),
      ]);
      expect(writes.map((response) => response.status).sort()).toEqual([200, 409]);
      expect(writes.find((response) => response.status === 409)?.body.code).toBe('answer_conflict');

      await other.reveal(other.queue[2].id, 22).expect(200);
      const currentItem = async () => {
        const { body } = await other.state(other.student.cookie).expect(200);
        return body.items.find((item: { active: boolean }) => item.active);
      };
      const choiceTask = await currentItem();
      const auto = (itemId: string, activationRevision: number, cookie = other.tutor.cookie) =>
        api()
          .put(`${other.path}/items/${itemId}/feedback/automatic`)
          .set('Cookie', cookie)
          .send({ activationRevision });
      const otherFeedback = async (publish: () => PromiseLike<unknown>) => {
        const next = Promise.all([nextChange(otherTutor), nextChange(otherStudent)]);
        await publish();
        await expect(next).resolves.toEqual(
          Array(2).fill({ sessionId: other.id, kind: 'feedback' })
        );
      };
      const [choice] = choiceTask.task.inputs;
      expect(choiceTask.task).toMatchObject({ format: 'single_choice' });
      expect(choice.choices).toEqual([
        { id: expect.any(String), label: 'A' },
        { id: expect.any(String), label: 'B' },
      ]);
      expect(JSON.stringify(choiceTask)).not.toMatch(/correctChoice|expectedPosition|acceptedText/);
      expect(choiceTask).not.toHaveProperty('tutorAnswerKey');
      const tutorReview = await other.state(other.tutor.cookie).expect(200);
      expect(tutorReview.body.items.find((item: { id: string }) => item.id === choiceTask.id))
        .toMatchObject({
          tutorAnswerKey: [{ inputId: choice.id, solutions: ['B'], correctChoiceIds: [choice.choices[1].id] }],
        });

      const choiceEdit = {
        clientEventId: randomUUID(),
        expectedRevision: 0,
        activationRevision: 23,
        value: choice.choices[0].id,
      };
      await other
        .save(choiceTask.id, choice.id, { ...choiceEdit, value: randomUUID() })
        .expect(400);
      await other.save(choiceTask.id, choice.id, choiceEdit).expect(200);
      expect((await currentItem()).answers[0]).toMatchObject({
        revision: 1,
        choices: [choice.choices[0]],
        correctness: null,
      });
      expect(await currentItem()).not.toHaveProperty('automaticFeedback');
      await auto(choiceTask.id, 23, other.student.cookie).expect(403);
      await auto(choiceTask.id, 23, first.tutor.cookie).expect(404);
      await auto(choiceTask.id, 22).expect(409);
      await otherFeedback(() => auto(choiceTask.id, 23).expect(204));
      await auto(choiceTask.id, 23).expect(204);
      expect((await currentItem()).automaticFeedback).toEqual([
        { inputId: choice.id, solutions: ['B'], correctChoiceIds: [choice.choices[1].id] },
      ]);
      expect((await currentItem()).answers[0].correctness).toBe(false);
      const clear = {
        ...choiceEdit,
        value: null,
        clientEventId: randomUUID(),
        expectedRevision: 1,
      };
      await otherFeedback(() => other.save(choiceTask.id, choice.id, clear).expect(200));
      expect((await currentItem()).answers[0]).toMatchObject({
        revision: 2,
        choices: [],
        text: null,
      });
      await other.reveal(other.queue[3].id, 23).expect(200);
      const blanks = await currentItem();
      expect(blanks.task).toMatchObject({ format: 'fill_blanks', passage: '[1] and [2]' });
      expect(JSON.stringify(blanks)).not.toMatch(/apple|pear/);
      await otherFeedback(() => auto(blanks.id, 24).expect(204));
      expect(
        (await currentItem()).automaticFeedback.map(
          (entry: { solutions: string[] }) => entry.solutions
        )
      ).toEqual([['apple'], ['pear']]);
      expect((await currentItem()).answers).toEqual([]);
      const [blankOne, blankTwo] = blanks.task.inputs;
      const blankEdit = {
        clientEventId: randomUUID(),
        expectedRevision: 0,
        activationRevision: 24,
        value: 'mango',
      };
      await other
        .save(blanks.id, blankOne.id, { ...blankEdit, value: 'x'.repeat(501) })
        .expect(400);
      await Promise.all([
        other.save(blanks.id, blankOne.id, blankEdit).expect(200),
        other
          .save(blanks.id, blankTwo.id, {
            ...blankEdit,
            clientEventId: randomUUID(),
            value: 'kiwi',
          })
          .expect(200),
      ]);
      expect((await currentItem()).answers.map((answer: { text: string }) => answer.text)).toEqual([
        'mango',
        'kiwi',
      ]);

      await other
        .save(blanks.id, blankOne.id, {
          ...blankEdit,
          clientEventId: randomUUID(),
          expectedRevision: 1,
          value: '  APPLE ',
        })
        .expect(200);
      expect((await currentItem()).answers[0]).toMatchObject({ revision: 2, correctness: true });
      expect(notices.get(firstStudent)?.some((notice) => notice.kind === 'feedback')).toBe(false);
      expect(notices.get(firstTutor)?.some((notice) => notice.kind === 'feedback')).toBe(false);

      for (const [index, order] of [
        [4, [2, 0]],
        [5, [0, 1, 2, 3]],
      ] as const) {
        const previousActivation = index + 20;
        await other.reveal(other.queue[index].id, previousActivation).expect(200);
        const activity = await currentItem();
        const field = activity.task.inputs[0];
        expect(activity).not.toHaveProperty('automaticFeedback');
        const edit = {
          clientEventId: randomUUID(),
          expectedRevision: 0,
          activationRevision: previousActivation + 1,
          value: order.map((position) => field.choices[position].id as string),
        };
        const { body: receipt } = await other.save(activity.id, field.id, edit).expect(200);
        await other.save(activity.id, field.id, edit).expect(200, receipt);
        expect((await currentItem()).answers[0].correctness).toBeNull();
        await auto(activity.id, previousActivation + 1).expect(204);
        expect((await currentItem()).answers[0].correctness).toBe(true);
      }

      const commentId = randomUUID();
      const comment = (text: string, id = commentId, activationRevision = 23) =>
        api()
          .put(`${first.path}/items/${activity.id}/feedback/comments/${id}`)
          .set('Cookie', first.tutor.cookie)
          .send({ activationRevision, inputId: field.id, reviewedRevision: 1, comment: text });
      const published = Promise.all([nextChange(firstTutor), nextChange(firstStudent)]);
      await comment('Add one more detail.').expect(204);
      await expect(published).resolves.toEqual(
        Array(2).fill({ sessionId: first.id, kind: 'feedback' })
      );
      await comment('Add one more detail.').expect(204);
      await comment('Changed text').expect(409);
      await comment('From a stale classroom', randomUUID(), 3).expect(409);
      const finalEdit = {
        clientEventId: randomUUID(),
        expectedRevision: 21,
        activationRevision: 23,
        value: 'Before End',
      };
      const closing = api().post(`${first.path}/end`).set('Cookie', first.tutor.cookie).expect(200);
      const switching = first.reveal(first.material, 23);
      const racingCommentId = randomUUID();
      const [, result, lastSave, lastComment] = await Promise.all([
        closing,
        switching,
        saveFirst(finalEdit),
        comment('Racing with End', racingCommentId),
      ]);
      expect([200, 409]).toContain(result.status);
      expect([200, 409]).toContain(lastSave.status);
      expect([204, 409]).toContain(lastComment.status);
      await saveFirst().expect(200, receipt);
      await saveFirst(finalEdit).expect(lastSave.status);
      await saveFirst({ ...finalEdit, clientEventId: randomUUID() }).expect(409);
      await first.reveal(first.taskItem, 23).expect(409);
      await comment('After End', randomUUID()).expect(409);
      await first
        .state(first.student.cookie)
        .expect(200)
        .expect(({ body }) => {
          expect(body.state).toBe('ended');
          expect(body.items.every((item: { active: boolean }) => !item.active)).toBe(true);
          expect(body.items[0].feedback).toEqual([
            { id: commentId, inputId: field.id, revision: 1, comment: 'Add one more detail.' },
            ...(lastComment.status === 204
              ? [
                  {
                    id: racingCommentId,
                    inputId: field.id,
                    revision: 1,
                    comment: 'Racing with End',
                  },
                ]
              : []),
          ]);
          expect(body.items[0].answers[0].text).toBe(
            lastSave.status === 200 ? 'Before End' : 'Confirmed 20'
          );
        });
      await expect(subscribe(firstTutor, first.id)).resolves.toEqual({ ok: false });
      await expect(firstStudent.timeout(3000).emitWithAck('classroom:presence')).resolves.toEqual({
        ok: false,
      });
      expect(await leaseCount()).toBe(0);
      expect(await tutorState()).not.toHaveProperty('studentPresence');
      expect(await tutorState()).not.toHaveProperty('taskProgress');
    } finally {
      for (const socket of sockets) socket.disconnect();
      await receivingApi.close();
    }
  }, 40000);
});
