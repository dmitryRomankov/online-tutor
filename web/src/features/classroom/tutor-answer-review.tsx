import { InlineBlanks } from '@/features/tasks/inline-blanks';
import type { ClassroomSnapshot } from './classroom-api';

export function TutorAnswerReview({ item }: { item: ClassroomSnapshot['items'][number] }) {
  const task = item.task;
  const inputs = task?.inputs ?? [];
  if (task?.format === 'fill_blanks' && task.passage) {
    return (
      <div aria-label="Tutor answer review" className="space-y-3">
        <InlineBlanks
          passage={task.passage}
          renderBlank={(number) => {
            const input = inputs.find(({ position }) => position === number);
            const saved = item.answers.find((answer) => answer.inputId === input?.id);
            return (
              <span className="rounded border px-2 py-1 font-medium wrap-anywhere">
                {saved?.text || 'Unanswered'}
              </span>
            );
          }}
        />
        {inputs.map((input) => {
          const expected = item.tutorAnswerKey?.find(({ inputId }) => inputId === input.id);
          return (
            expected && (
              <p key={input.id} className="text-sm wrap-anywhere">
                {input.label}: {expected.solutions.join(' / ')}
              </p>
            )
          );
        })}
      </div>
    );
  }
  return (
    <div className="space-y-4" aria-label="Tutor answer review">
      {inputs.map((input) => {
        const answer = item.answers.find((entry) => entry.inputId === input.id);
        const key = item.tutorAnswerKey?.find((entry) => entry.inputId === input.id);
        const ordered = input.kind === 'ordered_choices';
        return (
          <section key={input.id} className="space-y-2 rounded-md border p-3">
            <h4 className="font-medium wrap-anywhere">{input.label}</h4>
            {!!input.choices.length && (
              <ul className="divide-y">
                {input.choices.map((choice) => (
                  <li key={choice.id} className="flex flex-wrap gap-x-3 py-2 text-sm">
                    <span className="min-w-0 wrap-anywhere">{choice.label}</span>
                    {answer?.choices.some(({ id }) => id === choice.id) && (
                      <span className="font-medium">Student selected</span>
                    )}
                    {!ordered && key?.correctChoiceIds?.includes(choice.id) && (
                      <span className="font-medium text-emerald-700">Correct answer</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!answer?.text && !answer?.choices.length && (
              <p className="text-sm">Waiting for an answer</p>
            )}
            {answer?.text && (
              <p className="whitespace-pre-wrap wrap-anywhere">Student answer: {answer.text}</p>
            )}
            {ordered && !!answer?.choices.length && (
              <p className="wrap-anywhere">
                Student order: {answer.choices.map(({ label }) => label).join(' / ')}
              </p>
            )}
            {key && (!input.choices.length || ordered) && (
              <p className="wrap-anywhere">
                {ordered ? 'Expected order' : 'Accepted answers'}: {key.solutions.join(' / ')}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
