'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { deviceErrorMessage } from './device-error';

type Device = 'Camera' | 'Microphone';

export function DeviceCheck() {
  const [checking, setChecking] = useState<Device>();
  const [preview, setPreview] = useState<MediaStream>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const stream = useRef<MediaStream | undefined>(undefined);
  const request = useRef(0);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(
    () => () => {
      request.current++;
      stream.current?.getTracks().forEach((track) => track.stop());
    },
    []
  );

  useEffect(() => {
    if (video.current) video.current.srcObject = preview ?? null;
  }, [preview]);

  function stopPreview() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = undefined;
    setPreview(undefined);
  }

  async function check(device: Device) {
    const attempt = ++request.current;
    setChecking(device);
    setError('');
    setMessage('');
    stopPreview();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Device checks require a supported browser and a secure connection.');
        return;
      }
      const captured = await navigator.mediaDevices.getUserMedia({
        audio: device === 'Microphone',
        video: device === 'Camera',
      });
      if (attempt !== request.current || device === 'Microphone') {
        captured.getTracks().forEach((track) => track.stop());
      } else {
        stream.current = captured;
        setPreview(captured);
      }
      if (attempt === request.current) {
        setMessage(
          device === 'Camera'
            ? 'Camera preview is visible only to you.'
            : 'Microphone is available.'
        );
      }
    } catch (error) {
      if (attempt === request.current) setError(deviceErrorMessage(error, device));
    } finally {
      if (attempt === request.current) setChecking(undefined);
    }
  }

  return (
    <section
      aria-label="Check devices"
      className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6"
    >
      <h2 className="text-lg font-semibold">Check devices</h2>
      <p className="text-sm text-muted-foreground">
        Camera and microphone are off when you join the call. Device checks are private.
      </p>
      {preview && (
        <video
          ref={video}
          aria-label="Local camera preview"
          autoPlay
          muted
          playsInline
          className="aspect-video w-full max-w-sm rounded-xl bg-background object-cover"
        />
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3 phone:flex-col">
        {preview ? (
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => {
              stopPreview();
              setMessage('Camera check stopped.');
            }}
          >
            Stop camera check
          </Button>
        ) : (
          <Button
            variant="outline"
            className="min-h-11"
            disabled={!!checking}
            onClick={() => void check('Camera')}
          >
            {checking === 'Camera' ? 'Checking camera...' : 'Check camera'}
          </Button>
        )}
        <Button
          variant="outline"
          className="min-h-11"
          disabled={!!checking}
          onClick={() => void check('Microphone')}
        >
          {checking === 'Microphone' ? 'Checking microphone...' : 'Check microphone'}
        </Button>
      </div>
    </section>
  );
}
