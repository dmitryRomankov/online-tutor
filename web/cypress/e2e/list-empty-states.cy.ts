describe('List empty states', () => {
  for (const width of [1440, 402]) {
    it(`shows an Empty state for each empty list at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      let role = 'TUTOR';
      cy.intercept('GET', '**/api/auth/me', (request) =>
        request.reply({ body: { user: {
          id: 'account', name: 'Elena', lastname: 'Martin', email: 'elena@example.test', role,
        } } })
      );
      for (const path of ['tasks', 'lessons', 'homework', 'sessions/history', 'connections', 'connections/invitations']) {
        cy.intercept('GET', `**/api/${path}`, { body: [] });
      }
      const lists = [
        ['tasks', 'Create your first task.'],
        ['lessons', 'Create your first lesson.'],
        ['homework', 'No homework assigned yet.'],
        ['history', 'No past lessons yet.'],
        ['students', 'No students connected yet.'],
      ];
      for (const [path, message] of lists) {
        cy.visit(`/tutor/${path}`);
        cy.contains('[data-slot=empty]', message).should('be.visible');
        cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
      }
      cy.contains('[data-slot=empty]', 'No invitations yet.').should('be.visible');
      cy.then(() => { role = 'STUDENT'; });
      cy.visit('/student/homework');
      cy.contains('[data-slot=empty]', 'No homework assigned yet.').should('be.visible');
      cy.visit('/student/history');
      cy.contains('[data-slot=empty]', 'No past lessons yet.').should('be.visible');
    });
  }
});
