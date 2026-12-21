import { classroomSnapshot } from '../support/classroom';

describe('US14 classroom media', () => {
  const id = '0068b22e-6691-4a2f-9c19-b396b4be2166';
  const lessonId = 'f9ce7338-4cd0-4087-854f-8d5d15799a3d';
  const version = { id: lessonId, title: 'Conversation', number: 2, activityCount: 3 };
  const endpoint = `**/api/sessions/${id}`;
  const student = {
    id: 'student',
    name: 'Alex',
    lastname: 'Rivera',
    email: 'student@example.test',
    role: 'STUDENT',
  };
  const tutor = {
    id: 'tutor',
    name: 'Elena',
    lastname: 'Martin',
    email: 'tutor@example.test',
    role: 'TUTOR',
  };

  function checkEmbeddedPanel(width: number, heading: string) {
    cy.get('[data-slot="call-placeholder"]')
      .parent()
      .within(() => {
        cy.contains('h2', heading).should('be.visible');
        cy.contains('button', 'Join call').should('be.visible');
        cy.get('[data-slot="call-placeholder"]').should(
          width === 402 ? 'not.be.visible' : 'be.visible'
        );
      });
    cy.contains('button', 'Join call').then(($button) => {
      const top = $button[0].getBoundingClientRect().top;
      cy.get('.account-main').then(($main) => {
        const filler = $main[0].ownerDocument.createElement('div');
        filler.style.height = '200vh';
        $main[0].appendChild(filler);
      });
      cy.get('.account-main').scrollTo('bottom');
      cy.contains('button', 'Join call').should(($scrolled) => {
        expect($scrolled[0].getBoundingClientRect().top).to.be.lessThan(top);
      });
      cy.get('.account-main').scrollTo('top');
    });
  }

  for (const width of [1440, 402]) {
    it(`checks devices locally and retries call access at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      cy.intercept('GET', '**/api/auth/me', { body: { user: student } });
      let state: 'scheduled' | 'active' = 'scheduled';
      cy.intercept('GET', `${endpoint}/classroom-state`, (req) =>
        req.reply({ body: classroomSnapshot({ id, state, version }) })
      );
      const unavailable = {
        statusCode: 503,
        body: {
          code: 'media_unavailable',
          message: 'Audio and video are temporarily unavailable. Try again.',
        },
      };
      let tokenRequests = 0;
      cy.intercept('POST', `${endpoint}/media-token`, (req) => {
        tokenRequests++;
        req.reply(unavailable);
      }).as('mediaToken');
      let camera: MediaStreamTrack | undefined;
      cy.visit(`/student/sessions/${id}`, {
        onBeforeLoad(win) {
          cy.stub(win.navigator.mediaDevices, 'getUserMedia').callsFake(
            (constraints?: MediaStreamConstraints) => {
              if (constraints?.audio)
                return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
              const canvas = win.document.createElement('canvas');
              const stream = canvas.captureStream();
              camera = stream.getVideoTracks()[0];
              return Promise.resolve(stream);
            }
          );
        },
      });

      cy.contains('h1', 'Waiting room').should('be.visible');
      cy.contains('button', 'Check microphone').click();
      cy.contains('Microphone permission was denied.').should('be.visible');
      cy.contains('button', /^Check camera$/).click();
      cy.get('video[aria-label="Local camera preview"]').should('be.visible');
      cy.contains('button', 'Stop camera check').click();
      cy.then(() => expect(camera?.readyState).to.equal('ended'));
      cy.contains('button', /^Check camera$/).click();
      cy.get('video[aria-label="Local camera preview"]').should('be.visible');
      cy.screenshot(`private-device-check-${width}`, { capture: 'fullPage' });
      cy.then(() => {
        expect(tokenRequests).to.equal(0);
        state = 'active';
      });
      cy.contains('button', 'Join call', { timeout: 7000 }).should('be.visible');
      cy.then(() => expect(camera?.readyState).to.equal('ended'));
      checkEmbeddedPanel(width, 'Your tutor is choosing an activity');
      cy.contains('button', 'Join call').click();
      cy.wait('@mediaToken').its('response.statusCode').should('eq', 503);
      cy.contains('Audio and video are temporarily unavailable.').should('be.visible');
      cy.contains('Your tutor is choosing an activity').should('be.visible');
      cy.contains('button', 'Retry call').click();
      cy.wait('@mediaToken');
      cy.then(() => expect(tokenRequests).to.equal(2));
      cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
    });

    it(`shows ended state and retries media cleanup at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      cy.intercept('GET', '**/api/auth/me', { body: { user: tutor } });
      let state: 'active' | 'ended' = 'active';
      cy.intercept('GET', `${endpoint}/classroom-state`, (req) =>
        req.reply({ body: classroomSnapshot({ id, state, version }) })
      );
      let attempt = 0;
      cy.intercept('POST', `${endpoint}/end`, (req) => {
        state = 'ended';
        attempt++;
        if (attempt === 2) {
          req.reply({ statusCode: 503 });
          return;
        }
        req.reply({
          body: { id, state, version, ...(attempt === 1 && { mediaCleanup: 'pending' }) },
        });
      }).as('end');
      cy.visit(`/tutor/sessions/${id}`);
      cy.contains('button', 'Join call').should('be.visible');
      checkEmbeddedPanel(width, 'Preserved lesson');
      cy.contains('button', /^End lesson$/).click();
      cy.get('[role=alertdialog]')
        .contains('button', /^End lesson$/)
        .click();
      cy.wait('@end');
      cy.contains('h1', 'Session record').should('be.visible');
      cy.contains('button', 'Join call').should('not.exist');
      cy.contains('The lesson ended, but the call could not be closed.').should('be.visible');
      cy.contains('button', 'Retry closing call').click();
      cy.wait('@end').its('response.statusCode').should('eq', 503);
      cy.contains('Lesson storage is temporarily unavailable.').should('be.visible');
      cy.contains('button', 'Retry closing call').click();
      cy.wait('@end').its('response.statusCode').should('eq', 200);
      cy.contains('button', 'Retry closing call').should('not.exist');
      cy.contains('Completed session content is read-only.').should('be.visible');
    });
  }
});
