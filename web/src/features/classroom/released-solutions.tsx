import type { Activity } from './answer-drafts';

export function ReleasedSolutions({ item, editing }: { item: Activity; editing: boolean }) {
  if (!item.automaticFeedback) return null;
  return (
    <section
      aria-label="Released feedback"
      className="space-y-2 rounded-lg border border-info bg-info-surface p-3"
    >
      <h4 className="font-semibold">Released feedback</h4>
      {editing && (
        <p className="text-sm text-muted-foreground">Results apply to your last saved answer.</p>
      )}
      <dl className="space-y-2">
        {item.automaticFeedback.map(({ inputId, solutions }) => {
          const field = item.task?.inputs?.find((input) => input.id === inputId);
          const answer = item.answers.find((entry) => entry.inputId === inputId);
          const correct = answer?.correctness;
          return (
            <div key={inputId} className="wrap-anywhere text-sm">
              <dt className="font-medium">{field?.label ?? 'Answer'}</dt>
              <dd>
                Correct {solutions.length > 1 ? 'answers' : 'answer'}: {solutions.join(' · ')}
              </dd>
              <dd>
                {correct == null ? 'No saved answer to check' : correct ? 'Correct' : 'Incorrect'}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
