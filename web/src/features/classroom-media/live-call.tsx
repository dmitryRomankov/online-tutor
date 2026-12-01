'use client';

import { useEffect, useState } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  StartAudio,
  VideoTrack,
  isTrackReference,
  useConnectionState,
  useRoomContext,
  useTracks,
  useTrackToggle,
} from '@livekit/components-react';
import { ConnectionState, DisconnectReason, RoomEvent, Track } from 'livekit-client';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { deviceErrorMessage } from './device-error';

type LiveCallProps = {
  token: string;
  serverUrl: string;
  onLeave: () => void;
  onFailure: () => void;
  onReconnect: () => void;
};

type MediaToggleProps = {
  source: Track.Source.Camera | Track.Source.Microphone;
  onError: (error: string) => void;
};

const audioButton =
  'min-h-11 rounded-lg border border-input bg-card px-4 text-sm font-medium focus-visible:outline-ring';

function MediaToggle({ source, onError }: MediaToggleProps) {
  const label = source === Track.Source.Camera ? 'Camera' : 'Microphone';
  const { buttonProps, enabled, pending } = useTrackToggle({
    source,
    onDeviceError: (error) => onError(deviceErrorMessage(error, label)),
  });

  const state = useConnectionState();

  return (
    <Button
      {...buttonProps}
      type="button"
      variant="outline"
      className="min-h-11"
      aria-label={label}
      aria-pressed={enabled}
      disabled={pending || state !== ConnectionState.Connected}
      onClick={(event) => {
        onError('');
        buttonProps.onClick?.(event);
      }}
    >
      {label} {enabled ? 'on' : 'off'}
    </Button>
  );
}

function CallControls({ onLeave, onReconnect }: Pick<LiveCallProps, 'onLeave' | 'onReconnect'>) {
  const room = useRoomContext();
  useEffect(() => {
    room.on(RoomEvent.Reconnected, onReconnect);
    return () => {
      room.off(RoomEvent.Reconnected, onReconnect);
    };
  }, [room, onReconnect]);
  const [deviceError, setDeviceError] = useState('');
  const state = useConnectionState();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);

  return (
    <>
      {state !== ConnectionState.Connected && (
        <p role="status" className="text-sm text-muted-foreground">
          {state === ConnectionState.Connecting
            ? 'Connecting to the call…'
            : 'Reconnecting to the call…'}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {tracks.map((track) => (
          <figure key={track.participant.identity} className="min-w-0 space-y-2">
            {isTrackReference(track) && !track.publication.isMuted ? (
              <VideoTrack
                trackRef={track}
                className="aspect-video w-full rounded-xl bg-background object-cover"
              />
            ) : (
              <div className="grid aspect-video place-items-center rounded-xl border border-border bg-background text-sm text-muted-foreground">
                Camera off
              </div>
            )}
            <figcaption className="wrap-anywhere text-sm">
              {track.participant.isLocal ? 'You' : track.participant.name || 'Other participant'}
            </figcaption>
          </figure>
        ))}
      </div>
      {state === ConnectionState.Connected &&
        tracks.every((track) => track.participant.isLocal) && (
          <p className="text-sm text-muted-foreground">
            Waiting for the other participant to join the call.
          </p>
        )}
      {deviceError && (
        <p className="text-sm text-destructive" role="alert">
          {deviceError}
        </p>
      )}
      <RoomAudioRenderer />
      <div className="flex flex-wrap gap-3 phone:grid phone:grid-cols-2">
        <MediaToggle source={Track.Source.Microphone} onError={setDeviceError} />
        <MediaToggle source={Track.Source.Camera} onError={setDeviceError} />
        <StartAudio label="Enable audio playback" className={cn(audioButton, 'phone:col-span-2')} />
        <Button variant="outline" className="min-h-11 phone:col-span-2" onClick={onLeave}>
          Leave call
        </Button>
      </div>
    </>
  );
}

export function LiveCall({ token, serverUrl, onLeave, onFailure, onReconnect }: LiveCallProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect
      audio={false}
      video={false}
      onError={onFailure}
      onDisconnected={(reason) => {
        if (reason !== undefined && reason !== DisconnectReason.CLIENT_INITIATED) onFailure();
      }}
    >
      <CallControls onLeave={onLeave} onReconnect={onReconnect} />
    </LiveKitRoom>
  );
}
