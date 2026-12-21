import type {
  AnswerEdit,
  HomeworkDetail,
  HomeworkSubmission,
} from '../../src/features/homework/api';

const id = '04300000-cc18-4d17-9d47-fbb05d255d74';
const itemId = '04300000-cc18-4d17-9d47-fbb05d255d75';
const inputId = '04300000-cc18-4d17-9d47-fbb05d255d76';
const revisionId = '04300000-cc18-4d17-9d47-fbb05d255d77';
const path = `**/api/homework/${id}`;

for (const width of [1440, 402]) {
  describe(`US22 homework work at ${width}px`, () => {
    const url = `/student/homework/${id}`;
    let assignment: HomeworkDetail;
    beforeEach(() => {
      cy.viewport(width, width === 402 ? 874 : 900);
      cy.intercept('GET', '**/api/auth/me', {
        user: {
          id: 'student',
          role: 'STUDENT',
          name: 'Elena',
          lastname: 'Martin',
          email: 'test@example.test',
        },
      });
      assignment = {
        id,
        title: 'Weekend reflection',
        createdAt: '2026-12-01T10:00:00.000Z',
        dueAt: '2026-12-02T10:00:00.000Z',
        participantName: 'Alex Rivera',
        status: 'overdue',
        submittedAt: null,
        submittedLate: false,
        tasks: [
          {
            id: itemId,
            versionId: revisionId,
            title: 'Reflection',
            prompt: 'What did you learn?',
            passage: null,
            choices: [],
          },
        ],
        work: {
          revisionId,
          editable: true,
          inputs: [
            {
              id: inputId,
              itemId,
              kind: 'text',
              format: 'written_response',
              label: 'Reflection',
              required: true,
              revision: 0,
              value: null,
              choices: [],
            },
          ],
        },
      };
      cy.intercept('GET', path, (req) => req.reply({ body: assignment })).as('detail');
    });

    it('shows separate prompts and saves both homework answers', () => {
      const secondId = '04300000-cc18-4d17-9d47-fbb05d255d79';
      assignment.tasks[0].questionSet = true;
      assignment.work!.inputs[0].label = 'What did you see?';
      assignment.work!.inputs.push({
        ...assignment.work!.inputs[0], id: secondId, label: 'What did you learn?',
      });
      cy.intercept('PUT', `${path}/items/*/inputs/*/answer`, (req) => {
        const edit = req.body as AnswerEdit;
        const input = assignment.work!.inputs.find((entry) => req.url.includes(entry.id))!;
        input.revision = 1;
        input.value = edit.value;
        req.reply({ body: { clientEventId: edit.clientEventId, revision: 1, value: edit.value } });
      }).as('questionSave');
      cy.visit(url);
      cy.contains('label', 'What did you see?').should('be.visible');
      cy.get('textarea').first().type('The park');
      cy.wait('@questionSave').its('request.url').should('include', inputId);
      cy.contains('label', 'What did you learn?').should('be.visible');
      cy.get('textarea').eq(1).type('Past tense');
      cy.wait('@questionSave').its('request.url').should('include', secondId);
      cy.reload();
      cy.get('textarea').first().should('have.value', 'The park');
      cy.get('textarea').eq(1).should('have.value', 'Past tense');
    });

    it('autosaves a Single choice answer from the radio group', () => {
      const choiceId = '04300000-cc18-4d17-9d47-fbb05d255d78';
      Object.assign(assignment.work!.inputs[0], {
        kind: 'single_choice', format: 'single_choice', choices: [
          { id: choiceId, label: 'Practise speaking' },
          { id: revisionId, label: 'Read a book' },
        ],
      });
      cy.intercept('PUT', `${path}/items/*/inputs/*/answer`, (req) => {
        const edit = req.body as AnswerEdit;
        req.reply({ body: { clientEventId: edit.clientEventId, revision: 1, value: edit.value } });
      }).as('choiceSave');
      cy.visit(url);
      cy.get('[role=radiogroup]').contains('label', 'Practise speaking').click();
      cy.wait('@choiceSave').its('request.body.value').should('eq', choiceId);
      cy.get('[role=radio][aria-checked=true]').should('have.length', 1);
    });

    it('autosaves a blank typed inside the passage', () => {
      assignment.tasks[0].passage = 'Where [1] you?';
      Object.assign(assignment.work!.inputs[0], { format: 'fill_blanks', label: 'Blank 1' });
      cy.intercept('PUT', `${path}/items/${itemId}/inputs/${inputId}/answer`, (req) => {
        const edit = req.body as AnswerEdit;
        req.reply({ body: { clientEventId: edit.clientEventId, revision: 1, value: edit.value } });
      }).as('blankSave');
      cy.visit(url);
      cy.get('input[aria-label="Blank 1"]').parent('p').should('have.text', 'Where  you?');
      cy.get('input[aria-label="Blank 1"]').type('are');
      cy.wait('@blankSave').its('request.body.value').should('eq', 'are');
      cy.contains('Saved').should('be.visible');
    });

    it('recovers an acknowledgement, then flushes the final edit and reconciles a lost submit response', () => {
      let first: AnswerEdit | undefined;
      cy.intercept('PUT', `${path}/items/*/inputs/*/answer`, (req) => {
        const edit = req.body as AnswerEdit;
        const answer = assignment.work!.inputs[0];
        if (!first) {
          first = edit;
          answer.value = edit.value;
          answer.revision = 1;
          req.reply({ statusCode: 503, body: { message: 'Response lost.' } });
          return;
        }
        if (edit.expectedRevision === 0) {
          expect(edit).to.deep.equal(first);
        } else {
          expect(edit.expectedRevision).to.eq(1);
          answer.value = edit.value;
          answer.revision = 2;
        }
        req.reply({
          body: {
            clientEventId: edit.clientEventId,
            revision: answer.revision,
            value: answer.value,
          },
        });
      }).as('answer');
      cy.intercept('POST', `${path}/submit`, (req) => {
        expect(req.body).to.deep.equal({ revisionId, expectedRevisions: [2] });
        expect(assignment.work!.inputs[0].value).to.equal('I practised speaking again.');
        assignment = {
          ...assignment,
          status: 'submitted',
          submittedAt: '2026-12-03T10:00:00.000Z',
          submittedLate: true,
          feedback: {
            revisionId,
            inputs: [
              { itemId, inputId, answerRevision: 2, outcome: 'awaiting_review', solutions: [] },
            ],
          },
          work: { ...assignment.work!, editable: false },
        };
        req.reply({ statusCode: 503, body: { message: 'Response lost.' } });
      }).as('submit');
      cy.visit(url);
      cy.contains('Overdue').should('be.visible');
      cy.contains('button', 'Submit homework').click();
      cy.contains('Complete all required answers').should('be.visible');
      cy.get('textarea').type('I practised speaking.');
      cy.wait('@answer');
      cy.contains('button', 'Retry save').should('be.visible');
      cy.reload();
      cy.get('textarea').should('have.value', 'I practised speaking.');
      cy.contains('button', 'Retry save').click();
      cy.wait('@answer');
      cy.contains('Saved').should('be.visible');
      cy.get('textarea').clear().type('I practised speaking again.');
      cy.contains('button', 'Submit homework').click();
      cy.wait('@submit');
      cy.contains('Submitted late').should('be.visible');
      cy.contains('I practised speaking again.').should('be.visible');
      cy.get('textarea').should('not.exist');
      cy.document().then((document) =>
        expect(document.documentElement.scrollWidth).to.be.at.most(width)
      );
      cy.reload();
      cy.contains('Submitted late').should('be.visible');
      cy.contains('[data-slot=badge]', 'Awaiting tutor review').should('be.visible');
      cy.get('textarea').should('not.exist');
    });

    it('retries written feedback and shows the committed comment to the student', () => {
      const me = {
        id: 'tutor',
        role: 'TUTOR',
        name: 'Alex',
        lastname: 'Rivera',
        email: 'test@example.test',
      };
      cy.intercept('GET', '**/api/auth/me', (req) => req.reply({ user: me }));
      assignment = {
        ...assignment,
        status: 'submitted',
        submittedAt: '2026-12-02T09:00:00.000Z',
        canReview: true,
        work: { ...assignment.work!, editable: false },
      };
      assignment.work!.inputs[0].revision = 1;
      assignment.work!.inputs[0].value = 'I visited a friend.';
      assignment.feedback = {
        revisionId,
        inputs: [{ itemId, inputId, answerRevision: 1, outcome: 'awaiting_review', solutions: [] }],
      };
      let firstUrl: string | undefined;
      cy.intercept('PUT', `${path}/items/*/inputs/*/comments/*`, (req) => {
        expect(req.body).to.deep.equal({
          revisionId,
          expectedRevision: 1,
          comment: 'Add a specific example.',
        });
        if (!firstUrl) {
          firstUrl = req.url;
          req.reply({ statusCode: 503, body: { message: 'Save could not be confirmed.' } });
          return;
        }
        expect(req.url).to.equal(firstUrl);
        assignment.status = 'reviewed';
        assignment.feedback!.inputs[0].outcome = 'reviewed';
        assignment.feedback!.inputs[0].comments = [
          {
            id: inputId,
            comment: 'Add a specific example.',
            createdAt: '2026-12-02T10:00:00.000Z',
          },
        ];
        req.reply({ body: assignment });
      });
      cy.visit(`/tutor/homework/${id}`);
      cy.get('textarea').type('Add a specific example.');
      cy.contains('button', 'Save feedback').click();
      cy.contains('Save could not be confirmed.').should('be.visible');
      cy.get('textarea').should('have.value', 'Add a specific example.');
      cy.contains('button', 'Retry save').click();
      cy.contains('p', 'Add a specific example.').should('be.visible');
      cy.then(() => {
        me.role = 'STUDENT';
        me.id = 'student';
        assignment.canReview = false;
      });
      cy.visit(url);
      cy.contains('[data-slot=badge]', /^Reviewed$/).should('be.visible');
      cy.contains('p', 'Add a specific example.').should('be.visible');
      cy.get('textarea').should('not.exist');
    });

    it('shows objective feedback in the tutor’s locked submission', () => {
      cy.intercept('GET', '**/api/auth/me', {
        user: {
          id: 'tutor',
          role: 'TUTOR',
          name: 'Alex',
          lastname: 'Rivera',
          email: 'test@example.test',
        },
      });
      assignment = {
        ...assignment,
        status: 'reviewed',
        submittedAt: '2026-12-02T09:00:00.000Z',
        work: {
          revisionId,
          editable: false,
          inputs: [
            {
              ...assignment.work!.inputs[0],
              format: 'fill_blanks',
              label: 'Blank 1',
              revision: 1,
              value: 'visit',
            },
          ],
        },
        feedback: {
          revisionId,
          inputs: [
            {
              itemId,
              inputId,
              answerRevision: 1,
              outcome: 'incorrect',
              solutions: ['visited', 'called on'],
            },
          ],
        },
      };
      cy.visit(`/tutor/homework/${id}`);
      cy.contains('[data-slot=badge]', 'Incorrect').should('be.visible');
      cy.contains('Accepted answers: visited - called on').should('be.visible');
      cy.get('textarea').should('not.exist');
      cy.document().then((document) =>
        expect(document.documentElement.scrollWidth).to.be.at.most(width)
      );
    });

    it('confirms an explicit overwrite and retries the same submit snapshot', () => {
      const answer = assignment.work!.inputs[0];
      cy.intercept('PUT', `${path}/items/*/inputs/*/answer`, (req) => {
        const edit = req.body as AnswerEdit;
        if (edit.expectedRevision === 0) {
          answer.revision = 1;
          answer.value = 'Saved in another tab.';
          req.reply({
            statusCode: 409,
            body: { code: 'homework_conflict', message: 'Homework has changed.' },
          });
          return;
        }
        expect(edit.expectedRevision).to.eq(1);
        answer.revision = 2;
        answer.value = edit.value;
        req.reply({ body: { clientEventId: edit.clientEventId, revision: 2, value: edit.value } });
      });
      let initial: HomeworkSubmission | undefined;
      cy.intercept('POST', `${path}/submit`, (req) => {
        if (!initial) {
          initial = req.body;
          req.reply({ statusCode: 503, body: { message: 'Unavailable.' } });
          return;
        }
        expect(req.body).to.deep.equal(initial);
        assignment = {
          ...assignment,
          status: 'submitted',
          submittedAt: '2026-12-03T10:00:00.000Z',
          submittedLate: true,
          work: { ...assignment.work!, editable: false },
        };
        req.reply({ body: assignment });
      }).as('submit');
      cy.visit(url);
      cy.get('textarea').type('My answer.');
      cy.contains('Saved answer: Saved in another tab.').should('be.visible');
      cy.contains('button', 'Save my answer').click();
      cy.contains(/^Saved$/).should('be.visible');
      cy.contains('button', 'Submit homework').click();
      cy.wait('@submit');
      cy.contains('button', 'Retry submission').should('be.enabled').click();
      cy.wait('@submit');
    });
  });
}
