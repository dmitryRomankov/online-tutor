import { classroomSnapshot } from '../support/classroom';
import type { ClassroomSnapshot } from '../../src/features/classroom/classroom-api';

const id = 'ff68b22e-6691-4a2f-9c19-b396b4be2166';
const itemId = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
const endpoint = `**/api/sessions/${id}/classroom-state`;
const toastSelector = '[data-slot=toast]';
const toast = () => cy.get(toastSelector);
const progress = () => cy.get('[role=progressbar][aria-label="Active task progress"]');

describe('US20 tutor classroom progress and presence', () => {
  for (const width of [1440, 402]) {
    it(`updates progress and shows a toast only when the student connects at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 900);
      const item: ClassroomSnapshot['items'][number] = {
        id: itemId,
        active: true,
        position: 1,
        kind: 'task',
        text: null,
        link: null,
        hasImage: false,
        feedback: [],
        answers: [],
        task: { title: 'Weekend practice', prompt: 'Complete the activity.', passage: null },
      };
      const room = classroomSnapshot({
        id,
        state: 'active',
        queue: [],
        participantName: 'Elena Martin',
        activationRevision: 1,
        studentPresence: 'disconnected',
        items: [],
      });
      cy.intercept('GET', '**/api/auth/me', {
        body: {
          user: {
            id: 'TUTOR',
            name: 'Alex',
            lastname: 'Rivera',
            email: 'test@example.test',
            role: 'TUTOR',
          },
        },
      });
      cy.intercept('GET', endpoint, (req) => req.reply({ body: room })).as('snapshot');
      cy.visit(`/tutor/sessions/${id}`);
      cy.contains('Elena Martin').should('be.visible');
      cy.get('[data-slot="badge"][aria-label="Student connection: Offline"]')
        .should('be.visible')
        .and('have.attr', 'data-variant', 'secondary');
      toast().should('not.exist');
      progress().should('not.exist');
      cy.then(() => {
        room.studentPresence = 'connected';
        room.items = [item];
        room.taskProgress = { itemId, required: 5, answered: 3, percent: 60 };
      });
      toast().should('be.visible').and('contain.text', 'Student connected');
      cy.get('[data-slot="badge"][aria-label="Student connection: Online"]')
        .should('be.visible')
        .and('have.attr', 'data-variant', 'connected');
      progress().should('have.attr', 'aria-valuenow', '3');
      progress().should('have.attr', 'aria-valuemax', '5');
      progress().should('have.attr', 'aria-valuetext', '3 of 5 answered (60%)');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
      cy.screenshot(`classroom-progress-${width}`, { capture: 'viewport' });
      // Dismiss explicitly because Base UI pauses auto-dismiss while the toast is hovered or focused.
      toast().find('button[aria-label="Close toast"]').click();
      toast().should('not.exist');
      cy.wait('@snapshot');
      toast().should('not.exist');
      cy.then(() => {
        room.studentPresence = 'disconnected';
        room.taskProgress = { itemId, required: 5, answered: 2, percent: 40 };
      });
      cy.get('[aria-label="Student connection: Offline"]').should('be.visible');
      progress().should('have.attr', 'aria-valuetext', '2 of 5 answered (40%)');
      toast().should('not.exist');
      cy.then(() => {
        room.items = [];
        delete room.taskProgress;
      });
      progress().should('not.exist');
      cy.then(() => {
        room.state = 'ended';
        delete room.studentPresence;
      });
      cy.contains('h1', 'Session record').should('be.visible');
      toast().should('not.exist');
    });
  }

  it('marks cached progress and presence when the snapshot cannot refresh', () => {
    let fail = false;
    cy.intercept('GET', '**/api/auth/me', {
      body: {
        user: {
          id: 'TUTOR',
          name: 'Alex',
          lastname: 'Rivera',
          email: 'test@example.test',
          role: 'TUTOR',
        },
      },
    });
    const room = classroomSnapshot({
      id,
      state: 'active',
      queue: [],
      studentPresence: 'connected',
      taskProgress: { itemId, required: 1, answered: 1, percent: 100 },
      items: [
        {
          id: itemId,
          active: true,
          position: 1,
          kind: 'task',
          text: null,
          link: null,
          hasImage: false,
          answers: [],
          feedback: [],
          task: { title: 'Writing', prompt: 'Write a sentence.', passage: null },
        },
      ],
    });
    cy.intercept('GET', endpoint, (req) =>
      req.reply(fail ? { statusCode: 503, body: { message: 'Unavailable.' } } : { body: room })
    );
    cy.visit(`/tutor/sessions/${id}`);
    progress().should('have.attr', 'aria-valuenow', '1');
    toast().should('not.exist');
    cy.then(() => {
      fail = true;
    });
    cy.get('[aria-label="Student connection: Connection status unavailable"]')
      .should('be.visible')
      .and('have.attr', 'data-variant', 'outline');
    cy.contains('Showing last confirmed progress.').should('be.visible');
    toast().should('not.exist');
    cy.then(() => {
      fail = false;
    });
    cy.contains('button', 'Retry connection').click();
    cy.get('[aria-label="Student connection: Online"]').should('be.visible');
    toast().should('not.exist');
  });
});
