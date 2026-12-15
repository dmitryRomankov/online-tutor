import { classroomSnapshot } from '../support/classroom';

describe('US16 classroom recovery', () => {
  const id = '0068b22e-6691-4a2f-9c19-b396b4be2166';
  const itemId = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
  const inputId = '4244c58b-a1b7-43dc-865d-a9e88e4f2440';
  const endpoint = `**/api/sessions/${id}/classroom-state`;

  for (const width of [1440, 402]) {
    it(`restores confirmed work and opens the ended record at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      const tutor = width === 1440;
      cy.intercept('GET', '**/api/auth/me', {
        body: {
          user: {
            id: 'participant',
            name: 'Alex',
            lastname: 'Rivera',
            email: 'participant@example.test',
            role: tutor ? 'TUTOR' : 'STUDENT',
          },
        },
      });
      let state: 'active' | 'ended' = 'active';
      let unavailable = false;
      let revision = 1;
      const view = () =>
        classroomSnapshot({
          id,
          state,
          items: [
            {
              id: itemId,
              position: 1,
              active: state === 'active',
              kind: 'task',
              text: null,
              hasImage: false,
              link: null,
              task: {
                title: 'Describe your weekend',
                prompt: 'Write one sentence.',
                passage: null,
              },
              answers: [
                {
                  inputId,
                  label: 'Your sentence',
                  revision,
                  text: 'I walked to the park.',
                  choices: [],
                  correctness: null,
                },
              ],
              feedback: [],
            },
          ],
        });
      cy.intercept('GET', endpoint, (req) => {
        if (unavailable)
          req.reply({ statusCode: 503, body: { message: 'Connection interrupted' } });
        else req.reply({ body: view() });
      }).as('classroom');
      cy.visit(`/${tutor ? 'tutor' : 'student'}/sessions/${id}`);
      cy.contains('Saved revision 1').should('be.visible');
      cy.then(() => {
        unavailable = true;
      });
      cy.contains('Reconnecting to the classroom...', { timeout: 6000 }).should('be.visible');
      cy.contains('Saved revision 1').should('be.visible');
      cy.contains('button', 'Join call').should('be.disabled');
      if (tutor) cy.contains('button', /^End lesson$/).should('be.disabled');
      cy.screenshot(`classroom-reconnecting-${width}`, { capture: 'fullPage' });

      cy.window().then((win) => win.dispatchEvent(new Event('offline')));
      cy.contains('button', 'Retry connection').should('be.disabled');
      let restoredAt: number;
      cy.window().then((win) => {
        unavailable = false;
        revision = 2;
        restoredAt = Date.now();
        win.dispatchEvent(new Event('online'));
      });
      cy.contains('Saved revision 2', { timeout: 5000 })
        .should('be.visible')
        .then(() => {
          expect(Date.now() - restoredAt).to.be.lessThan(5000);
        });
      cy.contains('Reconnecting to the classroom...').should('not.exist');

      cy.then(() => {
        unavailable = true;
      });
      cy.contains('button', 'Retry connection', { timeout: 6000 }).should('be.visible');
      cy.then(() => {
        state = 'ended';
        unavailable = false;
      });
      cy.contains('button', 'Retry connection').click();
      cy.contains('h1', 'Session record').should('be.visible');
      cy.contains('Saved revision 2').should('be.visible');
      cy.contains('button', 'Join call').should('not.exist');
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
      cy.screenshot(`classroom-return-ended-${width}`, { capture: 'fullPage' });
    });
  }

  it('keeps the ended record when a delayed active snapshot races with End', () => {
    const tutor = {
      id: 'tutor',
      name: 'Elena',
      lastname: 'Martin',
      email: 'tutor@example.test',
      role: 'TUTOR',
    };
    const active = classroomSnapshot({ id, state: 'active' });
    const ended = classroomSnapshot({ id, state: 'ended' });
    let delayActiveResponse = false;
    let delayedReadStarted = false;
    let endedOnServer = false;
    cy.intercept('GET', '**/api/auth/me', { body: { user: tutor } });
    cy.intercept('GET', endpoint, (req) => {
      if (endedOnServer) req.reply({ body: ended });
      else if (delayActiveResponse) {
        delayedReadStarted = true;
        req.alias = 'staleRead';
        req.reply({ delay: 2500, body: active });
      } else req.reply({ body: active });
    });
    cy.intercept('POST', `**/api/sessions/${id}/end`, (req) => {
      endedOnServer = true;
      req.reply({ body: { id, state: 'ended', version: null } });
    }).as('end');
    cy.visit(`/tutor/sessions/${id}`);
    cy.contains('button', /^End lesson$/).click();
    cy.then(() => {
      delayActiveResponse = true;
    });
    cy.wrap(null).should(() => expect(delayedReadStarted).to.be.true);
    cy.get('[role=alertdialog]').contains('button', /^End lesson$/).click();
    cy.wait('@end');
    cy.contains('h1', 'Session record').should('be.visible');
    cy.wait('@staleRead');
    cy.contains('h1', 'Session record').should('be.visible');
    cy.contains('button', 'Join call').should('not.exist');
  });

  it('clears live content when the sign-in session expires during recovery', () => {
    cy.intercept('GET', '**/api/auth/me', {
      body: {
        user: {
          id: 'student',
          name: 'Alex',
          lastname: 'Rivera',
          email: 'student@example.test',
          role: 'STUDENT',
        },
      },
      times: 1,
    });
    cy.intercept('GET', endpoint, { body: classroomSnapshot({ id, state: 'active' }) });
    cy.visit(`/student/sessions/${id}`);
    cy.contains('button', 'Join call').should('be.visible');
    cy.intercept('GET', '**/api/auth/me', { statusCode: 401 });
    cy.intercept('GET', endpoint, {
      statusCode: 401,
      body: { message: 'Authentication required' },
    });
    cy.location('pathname', { timeout: 6000 }).should('eq', '/sign-in');
    cy.contains('Your session has ended.').should('be.visible');
  });
});
