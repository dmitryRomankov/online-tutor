import { AccountHome } from '@/features/auth/account-home';
import { HomeworkList } from '@/features/homework/homework-views';

export default function Page() {
  return (
    <AccountHome
      role="STUDENT"
      view="homework"
      back={{ href: '/student', label: 'Back to dashboard' }}
    >
      <HomeworkList tutor={false} />
    </AccountHome>
  );
}
