import type { ComponentProps } from 'react';
import { Textarea } from '@/components/ui/textarea';

export function WrittenAnswer(props: ComponentProps<typeof Textarea>) {
  return <Textarea {...props} className="field-sizing-fixed" rows={4} maxLength={5000} />;
}
