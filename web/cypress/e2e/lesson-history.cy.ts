import { classroomSnapshot } from '../support/classroom';

const ended = 'e09bd2e0-e976-4bbc-b606-598b33157775';
const cancelled = '3ea6be80-7062-4650-a3e0-e11cf759505a';

describe('US26 lesson history', () => {
  for (const [width, role] of [
    [1440, 'TUTOR'],
    [1440, 'STUDENT'],
    [402, 'TUTOR'],
    [402, 'STUDENT'],
  ] as const) {
    it(`opens read-only records from the ${role} workspace at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const base = `/${role.toLowerCase()}`;
      const date = '2026-01-02T10:00:00.000Z';
      cy.intercept('GET', '**/api/auth/me', {
        user: {
          id: role,
          role,
          name: 'Alex',
          lastname: 'Rivera'.repeat(12),
          email: 'alex@example.test',
        },
      });
      const entries = [
        { id: ended, title: 'Completed practice', state: 'ended' },
        { id: cancelled, title: 'Cancelled practice', state: 'cancelled' },
      ].map((entry) => ({
        ...entry,
        participantName: 'Elena Martin',
        scheduledStart: date,
        closedAt: date,
      }));
      let phase: 'error' | 'empty' | 'records' = 'error';
      cy.intercept('GET', '**/api/sessions/history', (req) => {
        if (phase === 'error') req.reply({ statusCode: 503, body: {} });
        else req.reply({ body: phase === 'empty' ? [] : entries });
      });
      cy.intercept('GET', '**/api/sessions', { sessions: [], serverNow: date });
      // The dashboard loads connections for both roles. Match the mocked signed-in session.
      cy.intercept('GET', '**/api/connections', { body: [] }).as('connections');
      for (const entry of entries) {
        cy.intercept(
          'GET',
          `**/api/sessions/${entry.id}/classroom-state`,
          classroomSnapshot({
            id: entry.id,
            state: entry.id === ended ? 'ended' : 'cancelled',
            title: entry.title,
            participantName: 'Elena Martin',
            scheduledStart: date,
            items:
              entry.id === ended
                ? [
                    {
                      id: ended,
                      kind: 'text',
                      position: 1,
                      active: false,
                      text: 'Preserved activity',
                      link: null,
                      hasImage: false,
                      task: null,
                      answers: [],
                      feedback: [],
                    },
                  ]
                : [],
          })
        );
      }
      cy.visit(base);
      cy.wait('@connections').its('response.statusCode').should('eq', 200);
      if (width === 402) {
        cy.get('button[aria-label="Open navigation"]')
          .should(($button) => {
            expect($button[0].getBoundingClientRect().width).to.be.at.least(44);
          })
          .click();
        cy.get('[role=dialog]')
          .contains('button', /^Close$/)
          .click();
        cy.focused().should('have.attr', 'aria-label', 'Open navigation');
        cy.get('button[aria-label="Open navigation"]').click();
        cy.get('[role=dialog]').within(() => {
          cy.contains('a', 'Students').should(role === 'TUTOR' ? 'exist' : 'not.exist');
          cy.contains('a', /^Lesson History$/).click();
        });
        cy.get('[role=dialog]').should('not.exist');
      } else {
        cy.get('[aria-label="Main navigation"]')
          .contains('a', /^Lesson History$/)
          .click();
      }
      cy.contains('a', 'Back to dashboard').should('have.attr', 'href', base);
      cy.contains('button', 'Try again').should('be.visible');
      cy.then(() => {
        phase = 'empty';
      });
      cy.contains('button', 'Try again').click();
      cy.contains('No past lessons yet.').should('be.visible');
      cy.then(() => {
        phase = 'records';
      });
      cy.reload();
      cy.contains('a', 'Completed practice').click();
      cy.contains('h1', 'Session record').should('be.visible');
      cy.contains('Preserved activity').should('be.visible');
      cy.contains('button', /^(Join|Start lesson|End lesson)$/).should('not.exist');
      cy.contains('a', 'Back to history').click();
      cy.contains('a', 'Cancelled practice').click();
      cy.contains('[data-slot=badge]', 'Cancelled').should('be.visible');
      cy.contains('Preserved activity').should('not.exist');
      cy.contains('button', /^Join$/).should('not.exist');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
    });
  }
});
