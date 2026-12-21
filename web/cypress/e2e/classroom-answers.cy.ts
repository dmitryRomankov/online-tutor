import { classroomSnapshot } from '../support/classroom';
import type { Activity, AnswerInput } from '../../src/features/classroom/answer-drafts';
import type { AnswerEdit } from '../../src/features/classroom/live-answer-api';

const session = 'ff68b22e-6691-4a2f-9c19-b396b4be2166';
const activity = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
const text = '380e50f5-a2fb-409c-a4a0-07b75c755890';
const extra = '242b255a-2c2d-4698-8d82-e237ad62e1bf';
const choice = 'd7828fa7-3fc4-4d46-b669-03e32547d112';
const otherChoice = '93dab1ad-927c-4c9d-9045-bee388678ac6';
const path = `**/api/sessions/${session}`;
const status = (value: string) => cy.contains('[id^=live-][role=status]', value);
const field = () => cy.get(`#live-${text}`).should('be.enabled');

function classroom(format = 'written_response', initial: Activity['answers'] = [], questionSet = false) {
  const answers = [...initial];
  let state: 'active' | 'ended' = 'active';
  let activationRevision = 1;
  let active = true;
  const fields: AnswerInput[] = [
    {
      id: text,
      label: format === 'fill_blanks' ? 'Blank 1' : 'Your answer',
      kind: format === 'single_choice' ? 'single_choice' : 'text',
      position: 1,
      choices:
        format === 'single_choice'
          ? [
              { id: choice, label: 'Visited the park' },
              { id: otherChoice, label: 'Read a book' },
            ]
          : [],
    },
    ...(format === 'fill_blanks'
      ? [{ id: extra, label: 'Blank 2', kind: 'text', position: 2, choices: [] }]
      : []),
  ];
  if (questionSet) {
    fields[0].label = 'What did you see?';
    fields.push({ id: extra, label: 'What did you learn?', kind: 'text', position: 2, choices: [] });
  }
  const record = (id: string, value: AnswerEdit['value'], revision: number) => {
    const input = fields.find((candidate) => candidate.id === id);
    const selected = input?.choices.filter((candidate) => candidate.id === value) ?? [];
    const entry = {
      inputId: id,
      label: input?.label ?? 'Your answer',
      choices: selected,
      text: input?.kind === 'text' && typeof value === 'string' ? value : null,
      revision,
      correctness: null,
    };
    const index = answers.findIndex((candidate) => candidate.inputId === id);
    if (index < 0) answers.push(entry);
    else answers[index] = entry;
  };
  cy.intercept('GET', '**/api/auth/me', {
    body: {
      user: {
        id: 'student-us18',
        name: 'Alex',
        lastname: 'Rivera',
        email: 'student@example.test',
        role: 'STUDENT',
      },
    },
  });
  cy.intercept('GET', `${path}/classroom-state`, (req) =>
    req.reply({
      body: classroomSnapshot({
        id: session,
        state,
        activationRevision,
        items: [
          {
            id: activity,
            active,
            position: 1,
            kind: 'task',
            text: null,
            link: null,
            hasImage: false,
            task: {
              title: 'Weekend reflection',
              prompt: 'What did you do?',
              passage: format === 'fill_blanks' ? '[1] and [2]' : null,
              format,
              questionSet,
              inputs: fields,
            },
            answers,
            feedback: [],
          },
        ],
      }),
    })
  ).as('classroom');
  return {
    record,
    end() {
      state = 'ended';
      active = false;
    },
    switchAway() {
      active = false;
      activationRevision++;
    },
    reopen() {
      active = true;
      activationRevision++;
    },
  };
}

function assertFits(width: number) {
  cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
}

describe('US18 live answer autosave', () => {
  for (const width of [1440, 402]) {
    it(`saves each written question independently at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const room = classroom('written_response', [], true);
      cy.intercept('PUT', `${path}/items/${activity}/answers/*`, (req) => {
        const input = req.url.split('/').at(-1)!;
        const edit: AnswerEdit = req.body;
        expect(edit.expectedRevision).to.eq(0);
        room.record(input, edit.value, 1);
        req.reply({ body: { clientEventId: edit.clientEventId, revision: 1, value: edit.value } });
      }).as('questionAnswer');
      cy.visit(`/student/sessions/${session}`);
      cy.get(`#live-${text}`).should('have.attr', 'aria-label', 'What did you see?').type('The park');
      cy.wait('@questionAnswer').its('request.url').should('include', text);
      cy.get(`#live-${extra}`).should('have.attr', 'aria-label', 'What did you learn?').type('Past tense');
      cy.wait('@questionAnswer').its('request.url').should('include', extra);
      cy.get(`#live-${text}`).should('have.value', 'The park');
      cy.get(`#live-${extra}`).should('have.value', 'Past tense');
    });
    it(`acknowledges only the committed value at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      const room = classroom();
      const edits: AnswerEdit[] = [];
      cy.intercept('PUT', `${path}/items/${activity}/answers/${text}`, (req) => {
        const edit: AnswerEdit = req.body;
        edits.push(edit);
        const revision = edit.expectedRevision + 1;
        room.record(text, edit.value, revision);
        req.reply({
          delay: edits.length === 1 ? 1500 : 600,
          body: { clientEventId: edit.clientEventId, revision, value: edit.value },
        });
      }).as('save');
      cy.visit(`/student/sessions/${session}`);
      field().type('I walked.');
      cy.wrap(null).should(() => expect(edits).to.have.length(1));
      status('Saving...').should('be.visible');
      status('Saved').should('not.exist');
      field().type(' Then I read.');
      cy.wait('@save').its('request.body.value').should('eq', 'I walked.');
      status('Saved').should('not.exist');
      cy.wait('@save').its('request.body').should('include', {
        value: 'I walked. Then I read.',
        expectedRevision: 1,
        activationRevision: 1,
      });
      status('Saved').should('be.visible');
      cy.contains('button', 'Submit').should('not.exist');
      assertFits(width);
      cy.screenshot(`student-answer-saved-${width}`);
    });

    it(`replays a lost acknowledgement after reload at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      const room = classroom();
      let original: AnswerEdit;
      cy.intercept('PUT', `${path}/items/${activity}/answers/${text}`, (req) => {
        const edit: AnswerEdit = req.body;
        if (!original) {
          original = edit;
          room.record(text, edit.value, 1);
          req.reply({ statusCode: 503, body: { code: 'unavailable' } });
          return;
        }
        expect(edit).to.deep.equal(original);
        req.reply({ body: { clientEventId: edit.clientEventId, value: edit.value, revision: 1 } });
      }).as('save');
      cy.visit(`/student/sessions/${session}`);
      field().type('Retain my draft');
      cy.wait('@save');
      status('Save could not be confirmed.').should('be.visible');
      if (width === 402) {
        cy.get('button[aria-label="Toggle sidebar"]').click();
        cy.get('[role=dialog]')
          .contains('button', /^Close$/)
          .click();
        field().should('have.value', 'Retain my draft');
      }
      cy.reload();
      field().should('have.value', 'Retain my draft');
      cy.wait('@save');
      status('Saved').should('be.visible');
    });

    it(`requires a deliberate overwrite and keeps a draft when the lesson ends at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      const room = classroom();
      let attempt = 0;
      cy.intercept('PUT', `${path}/items/${activity}/answers/${text}`, (req) => {
        const edit: AnswerEdit = req.body;
        attempt++;
        if (attempt === 1) {
          room.record(text, 'Saved from another tab', 1);
          req.reply({ statusCode: 409, body: { code: 'answer_conflict' } });
          return;
        }
        if (attempt === 3) {
          room.end();
          req.reply({ statusCode: 409, body: { code: 'answer_inactive' } });
          return;
        }
        expect(edit.expectedRevision).to.equal(1);
        room.record(text, edit.value, 2);
        req.reply({ body: { clientEventId: edit.clientEventId, value: edit.value, revision: 2 } });
      }).as('save');
      cy.visit(`/student/sessions/${session}`);
      field().type('My draft');
      cy.wait('@save');
      cy.contains('Saved from another tab').should('be.visible');
      cy.contains('button', 'Keep saved answer').should('be.enabled');
      cy.then(() => expect(attempt).to.equal(1));
      assertFits(width);
      cy.screenshot(`student-answer-conflict-${width}`);
      cy.contains('button', 'Overwrite saved answer').click();
      cy.wait('@save').its('request.body.value').should('eq', 'My draft');
      status('Saved').should('be.visible');
      field().clear().type('Unconfirmed text');
      cy.wait('@save');
      cy.contains('h1', 'Session record').should('be.visible');
      cy.contains('[aria-label="Unsaved drafts"]', 'Unconfirmed text').should('be.visible');
      cy.contains('[aria-label="Recovered lesson record"]', 'My draft').should('be.visible');
      cy.get('textarea').should('not.exist');
      assertFits(width);
    });
  }

  it('retains an offline draft across a switch and requires an explicit action on reopen', () => {
    const room = classroom();
    cy.intercept('PUT', `${path}/items/${activity}/answers/${text}`, (req) => {
      const edit: AnswerEdit = req.body;
      expect(edit.activationRevision).to.equal(3);
      room.record(text, edit.value, 1);
      req.reply({ body: { clientEventId: edit.clientEventId, value: edit.value, revision: 1 } });
    }).as('save');
    cy.visit(`/student/sessions/${session}`);
    field();
    cy.window().then((win) => win.dispatchEvent(new Event('offline')));
    field().type('Offline response');
    status('Offline or reconnecting.').should('be.visible');
    cy.then(room.switchAway);
    cy.window().then((win) => win.dispatchEvent(new Event('online')));
    cy.contains('[aria-label="Unsaved drafts"]', 'Offline response').should('be.visible');
    cy.then(room.reopen);
    field().should('have.value', 'Offline response');
    cy.contains('button', 'Use this draft').should('be.enabled').click();
    cy.wait('@save');
    status('Saved').should('be.visible');
  });

  it('autosaves and clears a multiple-choice selection without leaking an answer key', () => {
    const room = classroom('single_choice');
    cy.intercept('PUT', `${path}/items/${activity}/answers/${text}`, (req) => {
      const { value, clientEventId, expectedRevision }: AnswerEdit = req.body;
      const revision = expectedRevision + 1;
      room.record(text, value, revision);
      req.reply({ body: { clientEventId, value, revision } });
    }).as('save');
    cy.visit(`/student/sessions/${session}`);
    cy.get(`#live-${text}`).contains('label', 'Visited the park').click();
    cy.wait('@save').its('request.body.value').should('eq', choice);
    status('Saved').should('be.visible');
    cy.contains('button', 'Clear answer').click();
    cy.wait('@save').its('request.body.value').should('eq', null);
    status('Saved').should('be.visible');
    cy.contains('Correct').should('not.exist');
  });

  it('saves each blank as its own field', () => {
    const room = classroom('fill_blanks');
    cy.intercept('PUT', `${path}/items/${activity}/answers/*`, (req) => {
      const { value, clientEventId, expectedRevision }: AnswerEdit = req.body;
      const id = req.url.split('/').pop()!;
      expect(expectedRevision).to.equal(0);
      room.record(id, value, 1);
      req.reply({ body: { clientEventId, value, revision: 1 } });
    }).as('save');
    cy.visit(`/student/sessions/${session}`);
    field().parent('p').should('have.text', ' and ').find('input').should('have.length', 2);
    field().type('spring');
    cy.get(`#live-${extra}`).type('summer');
    cy.wait('@save').its('request.body.value').should('eq', 'spring');
    cy.wait('@save').its('request.body.value').should('eq', 'summer');
    cy.get('[id^=live-][role=status]').should(($statuses) => {
      expect($statuses.toArray().map((element) => element.textContent)).to.deep.equal([
        'Blank 1: Saved',
        'Blank 2: Saved',
      ]);
    });
  });
});
