import { AccountHome } from '@/features/auth/account-home';
import { AssignHomeworkForm } from '@/features/homework/homework-views';

export default function Page() {
  return (
    <AccountHome role="TUTOR" view="homework">
      <AssignHomeworkForm />
    </AccountHome>
  );
}
