'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { apiUrl, getApiHealth } from '@/lib/api';

export function ApiStatus() {
  const health = useQuery({
    queryKey: ['api-health'],
    queryFn: ({ signal }) => getApiHealth(signal),
  });
  const connected = health.data?.status === 'ok' && !health.isError;
  const label = connected
    ? 'Backend connected'
    : health.isPending
      ? 'Checking connection…'
      : 'Backend unavailable';

  return (
    <div
      className="status border-l pl-8 [&_p]:text-[14px] max-[700.01px]:border-t max-[700.01px]:border-l-0 max-[700.01px]:pt-5 max-[700.01px]:pl-0"
      role="status"
      aria-live="polite"
    >
      <Badge variant={connected ? 'default' : 'secondary'}>{label}</Badge>
      <p>
        {connected ? 'The lesson API is responding.' : 'Start both applications with npm run dev.'}
      </p>
      <a href={`${apiUrl}/docs`} target="_blank" rel="noreferrer">
        Open API documentation ↗
      </a>
    </div>
  );
}
