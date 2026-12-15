import { classroomSnapshot } from '../support/classroom';

const session = '380e50f5-a2fb-409c-a4a0-07b75c755891';
const itemId = '380e50f5-a2fb-409c-a4a0-07b75c755892';
const inputId = '380e50f5-a2fb-409c-a4a0-07b75c755893';
const first = '380e50f5-a2fb-409c-a4a0-07b75c755894';
const second = '380e50f5-a2fb-409c-a4a0-07b75c755895';
const formats = [
  'multiple_selection',
  'true_false',
  'matching',
  'word_ordering',
  'categorization',
  'error_correction',
  'image_labeling',
] as const;

type Format = (typeof formats)[number];

const kinds = {
  multiple_selection: 'multi_choice',
  true_false: 'single_choice',
  matching: 'single_choice',
  categorization: 'single_choice',
  word_ordering: 'ordered_choices',
  error_correction: 'text',
  image_labeling: 'text',
} as const;

const formatChoices = (format: Format) => {
  if (kinds[format] === 'text') return [];
  return [
    { id: first, label: format === 'true_false' ? 'True' : 'A' },
    { id: second, label: format === 'true_false' ? 'False' : 'B' },
  ];
};

function answer(format: Format) {
  switch (format) {
    case 'multiple_selection':
      cy.get('[role=checkbox]').first().click();
      return [first];
    case 'true_false':
      cy.contains('label', 'True').click();
      return first;
    case 'matching':
    case 'categorization':
      cy.contains('label', 'Exercise answer')
        .invoke('attr', 'for')
        .then((id) => {
          cy.get(`select[id="${id}"]`).select(first);
        });
      return first;
    case 'error_correction':
    case 'image_labeling':
      cy.contains('label', 'Exercise answer')
        .invoke('attr', 'for')
        .then((id) => {
          cy.get(`input[id="${id}"]`).type('went');
        });
      return 'went';
    case 'word_ordering':
      cy.contains('button', /^B$/).should('be.enabled').focus();
      cy.press(Cypress.Keyboard.Keys.SPACE);
      cy.press(Cypress.Keyboard.Keys.LEFT);
      cy.press(Cypress.Keyboard.Keys.SPACE);
      return [second, first];
  }
}

const signInStudent = () =>
  cy.intercept('GET', '**/api/auth/me', {
    body: {
      user: {
        id: 'STUDENT',
        name: 'Alex',
        lastname: 'Rivera',
        email: 'alex@example.test',
        role: 'STUDENT',
      },
    },
  });

describe('US28 additional task formats', () => {
  for (const width of [1440, 402]) {
    it(`opens each additional editor from its preview card at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      cy.intercept('GET', '**/api/auth/me', {
        body: {
          user: {
            id: 'TUTOR',
            name: 'Alex',
            lastname: 'Rivera',
            email: 'alex@example.test',
            role: 'TUTOR',
          },
        },
      });
      cy.intercept('GET', '**/api/tasks', { body: [] });
      cy.visit('/tutor/tasks/new');
      for (const format of formats) {
        cy.get(`a[href="/tutor/tasks/new?format=${format}"]`).click();
        cy.get('#task-title').should('be.visible');
        cy.contains('button', 'Preview as student').should('be.visible');
        cy.go('back');
        cy.contains('h1', 'Choose task format').should('be.visible');
      }
    });

    for (const format of formats) {
      it(`autosaves ${format} in class and homework at ${width}px`, () => {
        cy.viewport(width, width === 402 ? 874 : 1000);
        signInStudent();
        const choices = formatChoices(format);
        const marker = format === 'image_labeling' ? { x: 25, y: 50 } : undefined;
        const field = {
          id: inputId,
          label: 'Exercise answer',
          position: 1,
          kind: kinds[format],
          choices,
          marker,
        };
        const hasImage = format === 'image_labeling';
        const classPath = `**/api/sessions/${session}`;
        const homeworkPath = `**/api/homework/${session}`;
        cy.intercept('GET', `${classPath}/classroom-state`, {
          body: classroomSnapshot({
            id: session,
            state: 'active',
            activationRevision: 1,
            items: [
              {
                id: itemId,
                active: true,
                position: 1,
                kind: 'task',
                text: null,
                link: null,
                hasImage,
                answers: [],
                feedback: [],
                task: {
                  title: format,
                  prompt: 'Complete the exercise.',
                  passage: null,
                  format,
                  inputs: [field],
                },
              },
            ],
          }),
        });
        cy.intercept('GET', '**/items/*/image', { fixture: 'lesson.png' });
        cy.intercept('PUT', `${classPath}/items/${itemId}/answers/${inputId}`, (req) => {
          req.reply({
            body: { value: req.body.value, revision: 1, clientEventId: req.body.clientEventId },
          });
        }).as('liveAnswer');
        cy.visit(`/student/sessions/${session}`);
        const liveValue = answer(format);
        cy.wait('@liveAnswer').its('request.body.value').should('deep.equal', liveValue);

        cy.intercept('GET', homeworkPath, {
          body: {
            id: session,
            title: 'Practice',
            participantName: 'Alex Rivera',
            createdAt: '2026-12-01T10:00:00.000Z',
            submittedAt: null,
            submittedLate: false,
            dueAt: null,
            status: 'assigned',
            tasks: [
              {
                id: itemId,
                versionId: session,
                title: format,
                prompt: 'Complete the exercise.',
                passage: null,
                choices: choices.map(({ label }) => label),
                hasImage,
              },
            ],
            work: {
              revisionId: session,
              editable: true,
              inputs: [
                {
                  ...field,
                  itemId,
                  format,
                  label: 'Exercise answer',
                  required: true,
                  revision: 0,
                  value: null,
                },
              ],
            },
          },
        });
        cy.intercept('PUT', `${homeworkPath}/items/${itemId}/inputs/${inputId}/answer`, (req) => {
          req.reply({
            body: { value: req.body.value, revision: 1, clientEventId: req.body.clientEventId },
          });
        }).as('homeworkAnswer');
        cy.visit(`/student/homework/${session}`);
        const homeworkValue = answer(format);
        cy.wait('@homeworkAnswer').its('request.body.value').should('deep.equal', homeworkValue);
      });
    }

    it(`saves word ordering with mouse or touch at ${width}px`, () => {
      cy.viewport(width, width === 402 ? 874 : 1000);
      cy.intercept('GET', '**/api/auth/me', {
        body: {
          user: {
            id: 'STUDENT',
            name: 'Alex',
            lastname: 'Rivera',
            email: 'alex@example.test',
            role: 'STUDENT',
          },
        },
      });
      cy.intercept('GET', `**/api/sessions/${session}/classroom-state`, {
        body: classroomSnapshot({
          id: session,
          state: 'active',
          activationRevision: 1,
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
              task: {
                title: 'Order the words',
                prompt: 'Build a sentence.',
                passage: null,
                format: 'word_ordering',
                inputs: [
                  {
                    id: inputId,
                    label: 'Sentence',
                    position: 1,
                    kind: 'ordered_choices',
                    choices: [
                      { id: first, label: 'walked' },
                      { id: second, label: 'I' },
                    ],
                  },
                ],
              },
            },
          ],
        }),
      });
      cy.intercept(
        'PUT',
        `**/api/sessions/${session}/items/${itemId}/answers/${inputId}`,
        (req) => {
          expect(req.body.value).to.deep.equal([second, first]);
          req.reply({
            body: { value: req.body.value, revision: 1, clientEventId: req.body.clientEventId },
          });
        }
      ).as('saveOrder');
      cy.visit(`/student/sessions/${session}`);
      const pointer = { pointerId: 1, pointerType: width === 402 ? 'touch' : 'mouse' };
      cy.contains('button', /^I$/)
        .should('be.enabled')
        .scrollIntoView()
        .then(($button) => {
          cy.stub($button[0], 'setPointerCapture');
          cy.stub($button[0], 'hasPointerCapture').returns(true);
        });
      cy.contains('button', /^I$/).trigger('pointerdown', {
        ...pointer,
        eventConstructor: 'PointerEvent',
      });
      cy.contains('button', /^walked$/).then(($target) => {
        const rect = $target[0].getBoundingClientRect();
        const coords = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
        cy.contains('button', /^I$/)
          .trigger('pointermove', { ...pointer, ...coords, eventConstructor: 'PointerEvent' })
          .trigger('pointerup', { ...pointer, ...coords, eventConstructor: 'PointerEvent' });
      });
      cy.wait('@saveOrder');
      cy.get('[data-word-order] button').first().should('have.text', 'I');
    });
  }
});
