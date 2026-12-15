import Image from 'next/image';

export function LabelingImage({
  src,
  description,
  fields,
}: {
  src: string;
  description: string;
  fields: readonly { marker?: { x: number; y: number } | null }[];
}) {
  return (
    <div className="relative w-fit max-w-full">
      <Image
        src={src}
        alt={description}
        width={640}
        height={400}
        className="h-auto max-w-full rounded-lg"
        crossOrigin="use-credentials"
        unoptimized
      />
      {fields.map(
        ({ marker }, index) =>
          marker && (
            <span
              key={index}
              aria-hidden="true"
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary px-2 text-primary-foreground"
              style={{ left: `${marker.x}%`, top: `${marker.y}%` }}
            >
              {index + 1}
            </span>
          )
      )}
    </div>
  );
}
