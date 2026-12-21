'use client';

import { useEffect, useState } from 'react';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  StartAudio,
  VideoTrack,
  isTrackReference,
  useConnectionState,
  useIsSpeaking,
  type TrackReferenceOrPlaceholder,
  useRoomContext,
  useTracks,
  useTrackToggle,
} from '@livekit/components-react';
import { ConnectionState, DisconnectReason, RoomEvent, Track } from 'livekit-client';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { deviceErrorMessage } from './device-error';

type LiveCallProps = {
  compact?: boolean;
  toggleExpanded?: () => void;
  token: string;
  serverUrl: string;
  onLeave: () => void;
  onFailure: () => void;
  onReconnect: () => void;
};

type MediaToggleProps = {
  source: Track.Source.Camera | Track.Source.Microphone;
  onError: (error: string) => void;
  action: string;
};

const audioButton =
  'min-h-11 rounded-lg border border-input bg-card px-4 text-sm font-medium focus-visible:outline-ring';

function MediaToggle({ source, onError, action }: MediaToggleProps) {
  const label = source === Track.Source.Camera ? 'Camera' : 'Microphone';
  const { buttonProps, enabled, pending } = useTrackToggle({
    source,
    onDeviceError: (error) => onError(deviceErrorMessage(error, label)),
  });

  const state = useConnectionState();
  const Icon =
    source === Track.Source.Camera ? (enabled ? Video : VideoOff) : enabled ? Mic : MicOff;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          {...buttonProps}
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          aria-label={label}
          aria-pressed={enabled}
          disabled={pending || state !== ConnectionState.Connected}
          onClick={(event) => {
            onError('');
            buttonProps.onClick?.(event);
          }}
        >
          <Icon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{action}</TooltipContent>
    </Tooltip>
  );
}

const insetTile = 'absolute top-2 right-2 aspect-[4/3] w-1/4 rounded-lg border border-background';

function ParticipantTile({ track }: { track: TrackReferenceOrPlaceholder }) {
  const { participant } = track;
  const speaking = useIsSpeaking(participant);
  const initials =
    participant.name
      ?.trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0]?.toLocaleUpperCase())
      .join('') || '?';
  const label = participant.isLocal ? 'You' : participant.name || 'Other participant';
  const camera = isTrackReference(track) && track.publication.track && !track.publication.isMuted;
  return (
    <figure
      aria-label={speaking ? `${label}, speaking` : label}
      className={cn(
        'grid place-items-center overflow-hidden bg-muted',
        participant.isLocal ? 'absolute inset-0' : insetTile,
        speaking && 'ring-2 ring-inset ring-ring'
      )}
    >
      {camera ? (
        <VideoTrack trackRef={track} className="absolute inset-0 size-full object-cover" />
      ) : (
        <Avatar className={participant.isLocal ? 'size-14' : 'size-8'} aria-hidden="true">
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
      )}
      {speaking && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-2 ring-inset ring-ring motion-safe:animate-pulse"
        />
      )}
      {participant.isLocal && (
        <figcaption className="absolute bottom-1 left-1 rounded bg-background/90 px-1 text-xs">
          You
        </figcaption>
      )}
    </figure>
  );
}

function CallControls({
  onLeave,
  onReconnect,
  compact,
  toggleExpanded,
}: Pick<LiveCallProps, 'onLeave' | 'onReconnect' | 'compact' | 'toggleExpanded'>) {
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
  const remoteTrack = tracks.find((track) => !track.participant.isLocal);
  const localTrack = tracks.find((track) => track.participant.isLocal);

  return (
    <>
      {state !== ConnectionState.Connected && (
        <p role="status" className="text-sm text-muted-foreground">
          {state === ConnectionState.Connecting
            ? 'Connecting to the call...'
            : 'Reconnecting to the call...'}
        </p>
      )}
      <div
        data-slot="call-video"
        className="relative isolate aspect-video overflow-hidden rounded-xl border bg-muted"
      >
        {localTrack && <ParticipantTile track={localTrack} />}
        {remoteTrack ? (
          <ParticipantTile key={remoteTrack.participant.identity} track={remoteTrack} />
        ) : state === ConnectionState.Connected ? (
          <div className={cn(insetTile, 'grid place-items-center bg-muted p-1 text-center')}>
            <p role="status" className="text-xs text-muted-foreground">
              <span aria-hidden="true">Waiting...</span>
              <span className="sr-only">Waiting for the other participant to join.</span>
            </p>
          </div>
        ) : null}
        <div
          role="group"
          aria-label="Call controls"
          className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-transparent p-1.5 shadow"
        >
          <MediaToggle
            source={Track.Source.Microphone}
            onError={setDeviceError}
            action="Toggle microphone"
          />
          {!compact && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    className="size-8"
                    aria-label="Leave call"
                    onClick={onLeave}
                  >
                    <PhoneOff aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Leave call</TooltipContent>
              </Tooltip>
              <MediaToggle
                source={Track.Source.Camera}
                onError={setDeviceError}
                action="Toggle camera"
              />
            </>
          )}
          {toggleExpanded && (
            <Button type="button" variant="secondary" size="sm" onClick={toggleExpanded}>
              {compact ? 'Expand' : 'Collapse'}
            </Button>
          )}
        </div>
      </div>
      {deviceError && (
        <p className="text-sm text-destructive" role="alert">
          {deviceError}
        </p>
      )}
      <RoomAudioRenderer />
      <StartAudio label="Enable audio playback" className={audioButton} />
    </>
  );
}

export function LiveCall({
  token,
  serverUrl,
  onLeave,
  onFailure,
  onReconnect,
  compact,
  toggleExpanded,
}: LiveCallProps) {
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
      <CallControls
        onLeave={onLeave}
        onReconnect={onReconnect}
        compact={compact}
        toggleExpanded={toggleExpanded}
      />
    </LiveKitRoom>
  );
}
