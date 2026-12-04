import { AccountHome } from '@/features/auth/account-home';
import { SessionRecord } from '@/features/schedule/lesson-history';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <AccountHome role="TUTOR" view="history">
      <SessionRecord base="/tutor/history" id={id} />
    </AccountHome>
  );
}
