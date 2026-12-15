import { Fragment, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

export function matchesBlankCount(passage: string, count: number) {
  const markers = Array.from(passage.matchAll(/\[(\d+)\]/g));
  return (
    count > 0 &&
    markers.length === count &&
    markers.every((marker, index) => marker[1] === String(index + 1))
  );
}

export function InlineBlanks({
  passage,
  renderBlank,
}: {
  passage: string;
  renderBlank: (number: number) => ReactNode;
}) {
  return (
    <p className="wrap-anywhere whitespace-pre-wrap leading-9">
      {passage.split(/\[(\d+)\]/g).map((part, index) => (
        <Fragment key={index}>{index % 2 === 0 ? part : renderBlank(Number(part))}</Fragment>
      ))}
    </p>
  );
}

export function BlankInput({ number, className, ...props }: ComponentProps<typeof Input> & { number: number }) {
  return (
    <Input
      aria-label={`Blank ${number}`}
      autoComplete="off"
      maxLength={500}
      {...props}
      className={cn("mx-1 inline-block w-32 max-w-[calc(100%-0.5rem)] align-middle", className)}
    />
  );
}
