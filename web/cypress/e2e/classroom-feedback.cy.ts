import { classroomSnapshot } from '../support/classroom';
import { stubEmptySchedule } from '../support/schedule';
import type { Activity } from '../../src/features/classroom/answer-drafts';

const id = 'ff68b22e-6691-4a2f-9c19-b396b4be2166';
const itemId = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
const inputId = '380e50f5-a2fb-409c-a4a0-07b75c755890';
const secondInput = '380e50f5-a2fb-409c-a4a0-07b75c755891';
const wrongChoice = { id: '380e50f5-a2fb-409c-a4a0-07b75c755892', label: 'go' };
const correctChoice = { id: '380e50f5-a2fb-409c-a4a0-07b75c755893', label: 'went' };
const path = `**/api/sessions/${id}`;

function fixture(role: 'TUTOR' | 'STUDENT', format: 'single_choice' | 'fill_blanks' | 'written_response') {
  const item: Activity = {
    id: itemId,
    active: true,
    position: 1,
    kind: 'task',
    text: null,
    link: null,
    hasImage: false,
    feedback: [],
    answers: [],
    task: {
      title: 'Weekend practice',
      prompt: 'Complete the activity.',
      passage: format === 'fill_blanks' ? 'I [1] home and [2] dinner.' : null,
      format,
      inputs: [
        { id: inputId, label: 'Your answer', kind: format === 'single_choice' ? format : 'text', position: 1,
          choices: format === 'single_choice' ? [wrongChoice, correctChoice] : [] },
        ...(format === 'fill_blanks'
          ? [{ id: secondInput, label: 'Second blank', kind: 'text', position: 2, choices: [] }]
          : []),
      ],
    },
  };
  const record = (text: string, revision: number, correctness: boolean | null = null) => {
    item.answers = [{ inputId, label: 'Your answer', revision, text, correctness, choices: [] }];
  };
  const release = () => {
    item.automaticFeedback = [
      { inputId, solutions: ['went'], ...(format === 'single_choice' ? { correctChoiceIds: [correctChoice.id] } : {}) },
      ...(format === 'fill_blanks' ? [{ inputId: secondInput, solutions: ['ate', 'had'] }] : []),
    ];
  };
  cy.intercept('GET', '**/api/auth/me', {
    body: {
      user: { id: role, name: 'Alex', lastname: 'Rivera', email: 'test@example.test', role },
    },
  });
  cy.intercept('GET', `${path}/classroom-state`, (req) =>
    req.reply({
      body: classroomSnapshot({
        id,
        state: item.active ? 'active' : 'ended',
        items: [item],
        activationRevision: 1,
        queue: role === 'TUTOR' ? [] : undefined,
      }),
    })
  );
  return { item, record, release };
}

describe('US19 classroom feedback', () => {
  for (const width of [1440, 402]) {
    it(`reviews all options and confirms classroom exit at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const { item } = fixture('TUTOR', 'single_choice');
      stubEmptySchedule();
      cy.intercept('GET', '**/api/connections', { body: [] }).as('dashboardConnections');
      item.tutorAnswerKey = [{ inputId, solutions: ['went'], correctChoiceIds: [correctChoice.id] }];
      cy.visit(`/tutor/sessions/${id}`);
      if (width === 1440) {
        const sidebar = '[data-slot="sidebar"][data-collapsible="offcanvas"]';
        cy.get(sidebar).should('have.attr', 'data-state', 'collapsed');
        cy.get('[aria-label="Toggle sidebar"]').click();
        cy.get('[data-slot="sidebar"][data-state="expanded"]').should('exist');
        cy.get('[aria-label="Toggle sidebar"]').click();
        cy.get(sidebar).should('have.attr', 'data-state', 'collapsed');
      } else {
        cy.get('[data-mobile="true"]').should('not.exist');
      }
      cy.get('[aria-label="Tutor answer review"]').within(() => {
        cy.contains('go').should('be.visible');
        cy.contains('went').should('be.visible');
        cy.contains('Correct answer').should('be.visible');
        cy.contains('Waiting for an answer').should('be.visible');
      });
      cy.then(() => {
        item.answers = [{ inputId, label: 'Your answer', revision: 1, text: null, choices: [wrongChoice], correctness: null }];
      });
      cy.contains('Student selected').should('be.visible');
      cy.contains('a', 'Back to dashboard').click();
      cy.contains('button', 'Stay in lesson').should('have.focus').click();
      cy.location('pathname').should('eq', `/tutor/sessions/${id}`);
      cy.get('[aria-label="Toggle sidebar"]').click();
      const sidebar = width === 402 ? '[data-mobile="true"]' : '[data-slot="sidebar"][data-state="expanded"]';
      cy.get(sidebar).contains('a', /^Dashboard$/).click();
      cy.contains('button', 'Leave lesson').click();
      cy.wait('@dashboardConnections').its('response.statusCode').should('eq', 200);
      cy.location('pathname').should('eq', '/tutor');
    });

    it(`releases automatic solutions and keeps student autosave active at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const room = fixture('TUTOR', 'fill_blanks');
      cy.intercept('PUT', `${path}/items/${itemId}/feedback/automatic`, (req) => {
        expect(req.body).to.deep.equal({ activationRevision: 1 });
        room.release();
        req.reply(204);
      }).as('release');
      cy.visit(`/tutor/sessions/${id}`);
      cy.contains('button', 'Release feedback').click();
      cy.contains('button', 'Confirm release').click();
      cy.wait('@release');
      cy.contains('Feedback released').should('be.visible');

      const student = fixture('STUDENT', 'fill_blanks');
      student.record('go', 1, false);
      cy.intercept('PUT', `${path}/items/${itemId}/answers/${inputId}`, (req) => {
        const { value, expectedRevision, clientEventId } = req.body;
        student.record(value, expectedRevision + 1, value === 'went');
        req.reply({ delay: 450, body: { value, revision: expectedRevision + 1, clientEventId } });
      }).as('save');
      cy.visit(`/student/sessions/${id}`);
      cy.get(`#live-${inputId}`).should('be.enabled');
      cy.get('[aria-label="Released feedback"]').should('not.exist');
      cy.then(student.release);
      cy.get(`#live-${inputId}-feedback`).should('contain', 'Incorrect. Accepted: went');
      cy.get(`#live-${inputId}`).should('have.value', 'go');
      cy.screenshot(`inline-blank-feedback-${width}`);
      cy.get(`#live-${secondInput}-feedback`).should('contain', 'Accepted: ate - had');
      cy.get(`#live-${inputId}`).type('{selectall}went');
      cy.get(`#live-${inputId}-feedback`).should('not.contain', 'Correct');
      cy.wait('@save');
      cy.get(`#live-${inputId}-feedback`, { timeout: 6000 }).should('have.text', 'Correct');
      cy.get(`#live-${secondInput}-feedback`).should('contain', 'Accepted: ate - had');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
      cy.then(() => {
        student.item.active = false;
      });
      cy.contains('h1', 'Session record', { timeout: 6000 }).should('be.visible');
      cy.contains('Correct answer: went').should('be.visible');
      cy.get(`#live-${inputId}`).should('not.exist');
    });

    it(`grades only the saved radio selection at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const student = fixture('STUDENT', 'single_choice');
      student.item.answers = [
        { inputId, label: 'Your answer', revision: 1, text: null, correctness: null, choices: [wrongChoice] },
      ];
      cy.intercept('PUT', `${path}/items/${itemId}/answers/${inputId}`, (req) => {
        const { value, clientEventId, expectedRevision } = req.body;
        req.reply({ delay: 500, body: { value, revision: expectedRevision + 1, clientEventId } });
      }).as('saveChoice');
      cy.visit(`/student/sessions/${id}`);
      const wrongRow = `label[for="live-${inputId}-${wrongChoice.id}"]`;
      const correctRow = `label[for="live-${inputId}-${correctChoice.id}"]`;
      cy.get(wrongRow).should('not.contain', 'Incorrect');
      cy.get(correctRow).should('not.contain', 'Correct');
      cy.then(() => {
        student.item.answers[0].correctness = false;
        student.release();
      });
      cy.get(wrongRow, { timeout: 6000 }).should('contain', 'Incorrect');
      cy.get(wrongRow).find('svg.lucide-x').should('be.visible');
      cy.get(correctRow).find('svg.lucide-check').should('be.visible');
      cy.get(correctRow).find('.sr-only').should('have.text', 'Correct answer');
      cy.screenshot(`inline-choice-feedback-${width}`);
      cy.get(correctRow).should('contain', 'Correct answer').click();
      cy.get(wrongRow).should('not.contain', 'Incorrect');
      cy.wait('@saveChoice').its('request.body.value').should('eq', correctChoice.id);
      cy.get(correctRow).should('contain', 'Correct answer');
      cy.then(() => {
        student.item.answers[0] = {
          ...student.item.answers[0], revision: 2, correctness: true, choices: [correctChoice],
        };
      });
      cy.get(correctRow, { timeout: 6000 }).should('contain', 'Correct').and('not.contain', 'Correct answer');
      cy.contains('button', 'Clear answer').click();
      cy.wait('@saveChoice').its('request.body.value').should('eq', null);
      cy.then(() => {
        student.item.answers[0] = {
          ...student.item.answers[0], revision: 3, correctness: null, choices: [],
        };
      });
      cy.reload();
      cy.get(correctRow, { timeout: 6000 }).should('contain', 'Correct answer');
      cy.get(wrongRow).should('not.contain', 'Incorrect');
    });

    it(`retries a pinned written comment without losing it at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const room = fixture('TUTOR', 'written_response');
      room.record('First response', 1);
      let firstUrl = '';
      cy.intercept('PUT', `${path}/items/${itemId}/feedback/comments/*`, (req) => {
        expect(req.body).to.include({ reviewedRevision: 1, activationRevision: 1, inputId });
        if (!firstUrl) {
          firstUrl = req.url;
          req.reply({ statusCode: 503, body: { message: 'Try again shortly.' } });
          return;
        }
        expect(req.url).to.equal(firstUrl);
        room.item.feedback = [
          {
            id: req.url.split('/').pop()!,
            inputId,
            revision: 1,
            comment: req.body.comment,
          },
        ];
        req.reply(204);
      }).as('publish');
      cy.visit(`/tutor/sessions/${id}`);
      cy.contains('button', 'Write feedback').click();
      cy.then(() => room.record('Edited response', 2));
      cy.get('#live-tutor-comment').type('Add a detail.');
      cy.contains('button', 'Publish comment').click();
      cy.wait('@publish');
      cy.contains('[role=alert]', 'Try again shortly.').should('be.visible');
      cy.get('#live-tutor-comment').should('have.value', 'Add a detail.');
      cy.contains('Reviewing saved revision 1').should('be.visible');
      cy.contains('button', 'Retry publication').click();
      cy.wait('@publish');
      cy.contains('Comment published').should('be.visible');
      cy.contains('Tutor feedback - Your answer - revision 1').should('be.visible');
      cy.contains('Add a detail.').should('be.visible');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
    });
  }
});
