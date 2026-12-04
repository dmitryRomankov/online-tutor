import { AccountHome } from '@/features/auth/account-home';
import { LessonHistory } from '@/features/schedule/lesson-history';

export default function Page() {
  return (
    <AccountHome role="TUTOR" view="history" back={{ href: '/tutor', label: 'Back to dashboard' }}>
      <LessonHistory base="/tutor/history" />
    </AccountHome>
  );
}
