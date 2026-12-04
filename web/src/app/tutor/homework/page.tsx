import { AccountHome } from '@/features/auth/account-home';
import { HomeworkList } from '@/features/homework/homework-views';

export default function Page() {
  return (
    <AccountHome role="TUTOR" view="homework" back={{ href: '/tutor', label: 'Back to dashboard' }}>
      <HomeworkList tutor={true} />
    </AccountHome>
  );
}
