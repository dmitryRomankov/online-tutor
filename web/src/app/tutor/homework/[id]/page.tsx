import { AccountHome } from '@/features/auth/account-home';
import { HomeworkDetailView } from '@/features/homework/homework-views';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <AccountHome role="TUTOR" view="homework">
      <HomeworkDetailView tutor={true} id={id} />
    </AccountHome>
  );
}
