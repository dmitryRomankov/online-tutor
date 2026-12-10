describe('Task Library student preview', () => {
  const tasks = [
    { type: 'single_choice', title: 'Choice practice', prompt: 'Choose a verb', choices: ['went', 'gone'], correctChoiceIndex: 0 },
    { type: 'fill_blanks', title: 'Blanks practice', prompt: 'Complete the sentence', passage: 'I [1] yesterday.', blanks: [['went']] },
    { type: 'written_response', title: 'Writing practice', prompt: 'Describe your weekend' },
  ].map((task, index) => ({
    ...task, version: 1,
    id: `10000000-0000-4000-8000-00000000000${index}`,
    versionId: `20000000-0000-4000-8000-00000000000${index}`,
  }));

  for (const width of [1440, 402]) {
    it(`previews each task without saving or losing list context at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      cy.intercept('GET', '**/api/auth/me', {
        body: { user: { id: 'tutor', name: 'Elena', lastname: 'Martin', email: 'elena@example.test', role: 'TUTOR' } },
      });
      cy.intercept('GET', '**/api/tasks', { body: tasks });
      cy.intercept({ method: /POST|PUT|PATCH/, url: '**/api/tasks*' }, () => {
        throw new Error('Preview must never save an answer');
      });
      for (const task of tasks) {
        cy.intercept('GET', `**/api/tasks/${task.id}`, { body: task }).as(task.type);
      }
      let releaseFailure!: () => void;
      const pendingFailure = new Promise<void>((resolve) => { releaseFailure = resolve; });
      let retry = false;
      cy.intercept('GET', `**/api/tasks/${tasks[0].id}`, (request) => {
        if (retry) {
          request.reply({ body: tasks[0] });
          return;
        }
        return pendingFailure.then(() => { request.reply({ statusCode: 503 }); });
      }).as('choicePreview');
      cy.visit('/tutor/tasks');
      cy.get('#search-tasks').type('practice');
      cy.get('[aria-label="Edit task: Choice practice"]').should('be.visible')
        .and('have.attr', 'href', `/tutor/tasks/${tasks[0].id}`);
      cy.get('[aria-label="Preview task: Choice practice"]').click();
      cy.get('[role=dialog] [data-slot=skeleton]').should('have.length', 2);
      cy.then(() => releaseFailure());
      cy.contains('button', 'Retry preview').should('be.visible');
      cy.then(() => { retry = true; });
      cy.contains('button', 'Retry preview').click();
      cy.get('[role=dialog]').contains('label', /^went$/).click();
      cy.get('[role=dialog] [role=radio][aria-checked=true]').should('have.length', 1);
      cy.press(Cypress.Keyboard.Keys.ESC);
      cy.get('[role=dialog]').should('not.exist');
      cy.focused().should('have.attr', 'aria-label', 'Preview task: Choice practice');
      cy.get('#search-tasks').should('have.value', 'practice');
      cy.get('[aria-label="Preview task: Choice practice"]').click();
      cy.get('[role=dialog] [role=radio]').should('have.length', 2);
      cy.get('[role=dialog] [role=radio][aria-checked=true]').should('not.exist');
      cy.get('[role=dialog]').contains('button', 'Close').click();
      cy.get('#task-format').select('fill_blanks');
      cy.get('[aria-label="Preview task: Blanks practice"]').click();
      cy.get('[role=dialog] input[aria-label="Blank 1"]').parent('p').should('have.text', 'I  yesterday.');
      cy.get('[role=dialog] input[aria-label="Blank 1"]').type('went');
      cy.get('[role=dialog]').contains('button', 'Close').click();
      cy.get('#task-format').should('have.value', 'fill_blanks').select('written_response');
      cy.get('[aria-label="Preview task: Writing practice"]').click();
      cy.get('[role=dialog] textarea[rows=4][maxlength=5000]').type('I went hiking.');
      cy.get('[role=dialog]').should(($dialog) => {
        expect($dialog[0].getBoundingClientRect().right).to.be.at.most(width);
      });
    });
  }
});
