import { classroomSnapshot } from '../support/classroom';
import type { ClassroomSnapshot } from '../../src/features/classroom/classroom-api';

describe('US17 classroom reveal', () => {
  const id = '0068b22e-6691-4a2f-9c19-b396b4be2166';
  const task = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
  const note = '4244c58b-a1b7-43dc-865d-a9e88e4f2440';
  const input = '380e50f5-a2fb-409c-a4a0-07b75c755890';
  const path = `**/api/sessions/${id}`;

  for (const width of [1440, 402]) {
    it(`reveals, observes answers, and switches at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      let role: 'TUTOR' | 'STUDENT' = 'TUTOR';
      cy.intercept('GET', '**/api/auth/me', (req) =>
        req.reply({
          body: {
            user: {
              id: role,
              name: 'Alex',
              lastname: 'Rivera',
              email: 'example@example.test',
              role,
            },
          },
        })
      );
      let active: string | undefined;
      const revealed = new Set<string>();
      let revision = 0;
      let answer = 0;
      let conflict = true;
      const item = (itemId: string): ClassroomSnapshot['items'][number] => ({
        id: itemId,
        active: active === itemId,
        position: itemId === task ? 1 : 2,
        kind: itemId === task ? 'task' : 'text',
        task:
          itemId === task
            ? { title: 'Weekend practice', prompt: 'Write a sentence.', passage: null }
            : null,
        text: itemId === note ? 'Read this note together.' : null,
        link: null,
        hasImage: false,
        answers:
          answer && itemId === task
            ? [
                {
                  inputId: input,
                  label: 'Your sentence',
                  text: 'I walked to the park.',
                  choices: [],
                  revision: answer,
                  correctness: null,
                },
              ]
            : [],
        feedback: [],
      });
      cy.intercept('GET', `${path}/classroom-state`, (req) =>
        req.reply({
          body: classroomSnapshot({
            id,
            state: 'active',
            activationRevision: revision,
            items: [...revealed].map(item),
            queue:
              role === 'TUTOR'
                ? [
                    {
                      id: task,
                      title: 'Weekend practice',
                      kind: 'task',
                      active: active === task,
                      revealed: revealed.has(task),
                    },
                    {
                      id: note,
                      title: 'Read together',
                      kind: 'text',
                      active: active === note,
                      revealed: revealed.has(note),
                    },
                  ]
                : undefined,
          }),
        })
      );
      cy.intercept('PUT', `${path}/active-item`, (req) => {
        expect(role).to.equal('TUTOR');
        expect(req.body.expectedRevision).to.equal(revision);
        if (revealed.has(note) && conflict) {
          conflict = false;
          req.reply({
            statusCode: 409,
            body: { message: 'The active item changed. Review the current selection.' },
          });
          return;
        }
        active = req.body.lessonItemId;
        if (active) revealed.add(active);
        req.reply({ body: { activationRevision: ++revision } });
      }).as('selectItem');

      cy.visit(`/tutor/sessions/${id}`);
      cy.contains('li', 'Weekend practice').contains('button', 'Reveal').click();
      cy.wait('@selectItem').its('response.statusCode').should('eq', 200);
      cy.contains('li', 'Weekend practice').should('have.attr', 'aria-current', 'true');
      cy.contains('Waiting for a confirmed answer.').should('be.visible');
      cy.then(() => {
        answer = 1;
      });
      cy.contains('Saved revision 1', { timeout: 6000 }).should('be.visible');
      cy.contains('I walked to the park.').should('be.visible');
      cy.screenshot(`tutor-confirmed-answer-${width}`, { capture: 'fullPage' });
      cy.contains('li', 'Read together').contains('button', 'Reveal').click();
      cy.wait('@selectItem');
      cy.contains('Read this note together.').should('be.visible');
      cy.contains('li', 'Weekend practice').contains('button', 'Switch to').click();
      cy.wait('@selectItem').its('response.statusCode').should('eq', 409);
      cy.contains('[role="alert"]', 'The active item changed.').should('be.visible');
      cy.contains('li', 'Weekend practice').contains('button', 'Switch to').click();
      cy.wait('@selectItem').its('response.statusCode').should('eq', 200);
      cy.contains('Saved revision 1').should('be.visible');
      cy.contains('Read this note together.').should('not.exist');

      cy.then(() => {
        role = 'STUDENT';
        revealed.clear();
        active = undefined;
      });
      cy.visit(`/student/sessions/${id}`);
      cy.contains('Your tutor is choosing an activity').should('be.visible');
      cy.contains('Lesson items').should('not.exist');
      cy.contains('Weekend practice').should('not.exist');
      cy.screenshot(`student-before-reveal-${width}`, { capture: 'fullPage' });
      cy.then(() => {
        active = note;
        revealed.add(note);
        revision++;
      });
      cy.contains('Read this note together.', { timeout: 6000 }).should('be.visible');
      cy.contains('button', 'Reveal').should('not.exist');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
      cy.screenshot(`student-revealed-item-${width}`, { capture: 'fullPage' });
    });
  }
});
