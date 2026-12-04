import { AccountHome } from '@/features/auth/account-home';
import { LessonHistory } from '@/features/schedule/lesson-history';

export default function Page() {
  return (
    <AccountHome
      role="STUDENT"
      view="history"
      back={{ href: '/student', label: 'Back to dashboard' }}
    >
      <LessonHistory base="/student/history" />
    </AccountHome>
  );
}
