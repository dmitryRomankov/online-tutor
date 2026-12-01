import { classroomSnapshot } from '../support/classroom';
import type { Activity } from '../../src/features/classroom/answer-drafts';

const id = 'ff68b22e-6691-4a2f-9c19-b396b4be2166';
const itemId = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
const inputId = '380e50f5-a2fb-409c-a4a0-07b75c755890';
const path = `**/api/sessions/${id}`;

function fixture(role: 'TUTOR' | 'STUDENT', format: 'fill_blanks' | 'written_response') {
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
      passage: null,
      format,
      inputs: [{ id: inputId, label: 'Your answer', kind: 'text', position: 1, choices: [] }],
    },
  };
  const record = (text: string, revision: number, correctness: boolean | null = null) => {
    item.answers = [{ inputId, label: 'Your answer', revision, text, correctness, choices: [] }];
  };
  const release = () => {
    item.automaticFeedback = [{ inputId, solutions: ['went'] }];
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
      cy.intercept('PUT', `${path}/items/${itemId}/answers/${inputId}`, (req) => {
        const { value, expectedRevision, clientEventId } = req.body;
        student.record(value, expectedRevision + 1, value === 'went');
        req.reply({ delay: 450, body: { value, revision: expectedRevision + 1, clientEventId } });
      }).as('save');
      cy.visit(`/student/sessions/${id}`);
      cy.get(`#live-${inputId}`).should('be.enabled');
      cy.get('[aria-label="Released feedback"]').should('not.exist');
      cy.then(student.release);
      cy.contains('[aria-label="Released feedback"]', 'Correct answer: went', {
        timeout: 6000,
      }).should('be.visible');
      cy.get(`#live-${inputId}`).type('went');
      cy.contains('Results apply to your last saved answer.').should('be.visible');
      cy.wait('@save');
      cy.contains('[aria-label="Released feedback"] dd', /^Correct$/, { timeout: 6000 }).should(
        'be.visible'
      );
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
      cy.then(() => {
        student.item.active = false;
      });
      cy.contains('h1', 'Session record', { timeout: 6000 }).should('be.visible');
      cy.contains('Correct answer: went').should('be.visible');
      cy.get(`#live-${inputId}`).should('not.exist');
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
      cy.contains('Tutor feedback · Your answer · revision 1').should('be.visible');
      cy.contains('Add a detail.').should('be.visible');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
    });
  }
});
