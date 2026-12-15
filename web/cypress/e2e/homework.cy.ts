const versionId = '04300000-cc18-4d17-9d47-fbb05d255d71';
const connectionId = '04300000-cc18-4d17-9d47-fbb05d255d72';
const itemId = '04300000-cc18-4d17-9d47-fbb05d255d73';
const assignmentId = '04300000-cc18-4d17-9d47-fbb05d255d74';
const assignment = {
  id: assignmentId,
  title: 'Weekend practice',
  createdAt: '2026-12-03T10:00:00.000Z',
  dueAt: null,
  participantName: 'Elena Martin',
  status: 'assigned',
  tasks: [
    {
      id: itemId,
      versionId,
      title: 'Reflection',
      prompt: 'What did you learn?',
      passage: null,
      choices: [],
    },
  ],
};

for (const width of [1440, 402]) {
  describe(`US21 homework at ${width}px`, () => {
    function account(role: 'TUTOR' | 'STUDENT') {
      cy.viewport(width, width === 402 ? 874 : 900);
      cy.intercept('GET', '**/api/auth/me', {
        user: { id: role, role, name: 'Alex', lastname: 'Rivera', email: 'test@example.test' },
      });
    }

    it('assigns an ordered selection and safely retries after a lost acknowledgement', () => {
      account('TUTOR');
      cy.intercept('GET', '**/api/connections', [
        {
          id: connectionId,
          person: {
            id: 'STUDENT',
            name: 'Elena',
            lastname: 'Martin',
          },
          linkedAt: '2026-12-03T10:00:00.000Z',
        },
      ]);
      cy.intercept('GET', '**/api/tasks', {
        delay: 1000,
        body: [{ id: itemId, version: 1, versionId, title: 'Reflection', type: 'written_response' }],
      });
      let original: unknown;
      cy.intercept('POST', '**/api/homework', (req) => {
        if (!original) {
          original = req.body;
          req.reply({ statusCode: 503, body: { message: 'Try again.' } });
          return;
        }
        expect(req.body).to.deep.equal(original);
        expect(req.body).to.include({ title: assignment.title, dueAt: null, connectionId });
        expect(req.body.taskVersionIds).to.deep.equal([versionId]);
        req.reply({ statusCode: 201, body: assignment });
      }).as('assignment');
      cy.intercept('GET', `**/api/homework/${assignmentId}`, assignment);
      cy.visit('/tutor/homework/new');
      cy.contains('[role="status"]', 'Loading students and tasks...')
        .find('[data-slot="skeleton"]')
        .first()
        .should('be.visible');
      cy.get('#homework-title').type(assignment.title);
      cy.get('#homework-student').select(connectionId);
      cy.get('input[type=checkbox]').check();
      cy.contains('button', 'Assign homework').click();
      cy.wait('@assignment');
      cy.contains('Try again.').should('be.visible');
      cy.contains('button', 'Assign homework').click();
      cy.wait('@assignment');
      cy.location('pathname').should('eq', `/tutor/homework/${assignmentId}`);
      cy.contains('h1', assignment.title).should('be.visible');
    });

    it('opens read-only homework and handles an unavailable direct link', () => {
      account('STUDENT');
      cy.intercept('GET', '**/api/homework', [
        { ...assignment, status: 'overdue', dueAt: '2026-12-01T10:00:00.000Z' },
      ]);
      cy.intercept('GET', `**/api/homework/${assignmentId}`, { delay: 1000, body: assignment });
      cy.visit('/student/homework');
      cy.contains('Overdue').should('be.visible');
      cy.contains('a', assignment.title).click();
      cy.contains('[role="status"]', 'Loading homework details...')
        .find('[data-slot="skeleton"]')
        .first()
        .should('be.visible');
      cy.contains('What did you learn?').should('be.visible');
      cy.contains('No due date').should('be.visible');
      cy.get('button').contains('Submit homework').should('not.exist');
      cy.document().then((document) =>
        expect(document.documentElement.scrollWidth).to.be.at.most(width)
      );
      const unavailableId = '04300000-cc18-4d17-9d47-fbb05d255d75';
      cy.intercept('GET', `**/api/homework/${unavailableId}`, {
        statusCode: 404,
        body: { code: 'homework_missing', message: 'Homework is unavailable.' },
      }).as('unavailableHomework');
      cy.visit(`/student/homework/${unavailableId}`);
      cy.wait('@unavailableHomework').its('response.statusCode').should('eq', 404);
      cy.contains('h1', 'Homework unavailable').should('be.visible');
    });
  });
}
