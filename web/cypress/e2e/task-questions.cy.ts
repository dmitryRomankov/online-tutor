import type { QuestionTask } from '../../src/features/tasks/api';

const id = 'b81ae21b-a696-4c1a-b0d9-72a0c72ac7fe';
const versionId = 'b81ae21b-a696-4c1a-b0d9-72a0c72ac7ff';

for (const width of [1440, 402]) {
  it(`authors, reorders, previews and reopens independent questions at ${width}px`, () => {
    cy.viewport(width, width === 402 ? 874 : 900);
    let saved: QuestionTask;
    cy.intercept('GET', '**/api/auth/me', {
      body: { user: { id, role: 'TUTOR', name: 'Alex', lastname: 'Rivera', email: 'tutor@example.test' } },
    });
    cy.intercept('POST', '**/api/tasks', (req) => {
      expect(req.body.questions.map((question: { prompt: string }) => question.prompt))
        .to.deep.equal(['Second prompt', 'First prompt']);
      expect(req.body.questions.map((question: { keys: number[] }) => question.keys))
        .to.deep.equal([[0], [1]]);
      saved = { ...req.body, id, versionId, version: 1 };
      req.reply(201, saved);
    }).as('saveQuestions');
    cy.intercept('GET', '**/api/tasks', (req) => req.reply(saved ? [saved] : []));
    cy.intercept('GET', `**/api/tasks/${id}`, (req) => req.reply(saved));
    cy.visit('/tutor/tasks/new?format=single_choice');
    cy.get('#task-title').type('Weekend questions');
    cy.get('#task-prompt').type('First prompt');
    cy.get('input[name="choices.0.label"]').type('Shared option');
    cy.get('input[name="choices.1.label"]').type('First answer');
    cy.get('input[name=correctChoice]').eq(1).check();
    cy.contains('button', /^Add question$/).click();
    cy.focused().should('have.id', 'question-1-prompt').type('Second prompt');
    cy.get('#question-1-option-0').type('Second answer');
    cy.get('#question-1-option-1').type('Shared option');
    cy.get('input[name=correct-1]').first().check();
    cy.get('#question-1-prompt').closest('section').contains('button', /^Add option$/).click();
    cy.get('#question-1-option-2').type('Temporary option');
    cy.get('#question-1-prompt').closest('section').find('button[aria-label="Remove option 3"]').click();
    cy.get('#question-1-option-2').should('not.exist');
    cy.get('input[name=correct-1]').first().should('be.checked');
    cy.contains('button', 'Question 2: Second prompt').closest('section').contains('button', 'Move up').click();
    cy.contains('button', /^Add question$/).click();
    cy.contains('button', 'Question 3').closest('section').contains('button', 'Remove question').click();
    cy.contains('button', 'Preview as student').click();
    cy.get('[role=radiogroup]').should('have.length', 2).first().should('contain', 'Second answer')
      .and('not.contain', 'First answer');
    cy.contains('button', 'Back to editor').click();
    cy.contains('button', 'Save task').click();
    cy.wait('@saveQuestions');
    cy.get('[aria-label="Preview task: Weekend questions"]').click();
    cy.get('[role=dialog]').find('[role=radiogroup]').should('have.length', 2);
    cy.get('[role=dialog]').contains('1. Second prompt').should('be.visible');
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get('[aria-label="Edit task: Weekend questions"]').click();
    cy.contains('button', 'Question 1: Second prompt').should('be.visible');
    cy.contains('button', 'Save task').should('be.disabled');

    cy.intercept('GET', `**/api/lessons/${id}`, {
      body: { id, versionId, version: 1, title: 'Weekend lesson', items: [{ kind: 'task', taskVersionId: versionId }] },
    });
    cy.intercept('GET', `**/api/lessons/tasks/${versionId}`, (req) => req.reply({
      type: 'single_choice', title: saved.title, version: 1, prompt: saved.prompt,
      passage: null, choices: [], latest: null,
      questions: saved.questions.map(({ prompt, options }) => ({ prompt, options })),
    }));
    cy.visit(`/tutor/lessons/${id}`);
    cy.contains('button', 'Preview lesson').click();
    cy.get('[aria-labelledby="lesson-preview"]').within(() => {
      cy.get('[role=radiogroup]').should('have.length', 2);
      cy.contains('1. Second prompt').should('be.visible');
      cy.contains('2. First prompt').should('be.visible');
    });
  });
}
