import { cloneElement, type ReactNode } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRoomContext } from '@livekit/components-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LiveCall } from './live-call';

beforeAll(() => {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let denyMicrophone = true;
let remoteJoined = true;
let camerasOn = false;
let remoteSpeaking = false;
const local = { identity: 'local', name: 'Alex Rivera', isLocal: true };
const remote = { identity: 'remote', name: 'Elena Martin', isLocal: false };

jest.mock('livekit-client', () => ({
  RoomEvent: { Reconnected: 'reconnected' },
  ConnectionState: { Connected: 'connected' },
  DisconnectReason: { CLIENT_INITIATED: 1 },
  Track: { Source: { Camera: 'camera', Microphone: 'microphone' } },
}));

jest.mock('@livekit/components-react', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const room = { on: jest.fn(), off: jest.fn() };
  return {
    useRoomContext: jest.fn(() => room),
    LiveKitRoom: ({
      children,
      audio,
      video,
      onMouseEnter,
      onMouseLeave,
    }: {
      children: ReactNode;
      audio: boolean;
      video: boolean;
      onMouseEnter: () => void;
      onMouseLeave: () => void;
    }) => (
      <div data-testid="room" data-audio={audio} data-video={video} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
        {children}
      </div>
    ),
    RoomAudioRenderer: () => <div data-testid="room-audio" />,
    StartAudio: () => <button>Enable audio playback</button>,
    useConnectionState: () => 'connected',
    useTracks: () => [
      { participant: local, publication: camerasOn ? { track: {}, isMuted: false } : undefined },
      ...(remoteJoined
        ? [{ participant: remote, publication: camerasOn ? { track: {}, isMuted: false } : undefined }]
        : []),
    ],
    useIsSpeaking: (participant: typeof remote) => !participant.isLocal && remoteSpeaking,
    isTrackReference: (track: { publication?: unknown }) => Boolean(track.publication),
    VideoTrack: ({ trackRef }: { trackRef: { participant: typeof local } }) => (
      <video data-testid={trackRef.participant.isLocal ? 'local-video' : 'remote-video'} />
    ),
    useTrackToggle: ({
      source,
      onDeviceError,
    }: {
      source: string;
      onDeviceError: (error: Error) => void;
    }) => {
      const [enabled, setEnabled] = useState(false);
      return {
        enabled,
        pending: false,
        buttonProps: {
          onClick: () => {
            if (source === 'microphone' && denyMicrophone) {
              onDeviceError(new DOMException('Denied', 'NotAllowedError'));
              return;
            }
            setEnabled(!enabled);
          },
        },
      };
    },
  };
});

it('keeps both tracks off initially, toggles each independently and explains denied access', async () => {
  denyMicrophone = true;
  const user = userEvent.setup();
  const leave = jest.fn();
  const rejoined = jest.fn();
  const { unmount } = render(
    <LiveCall
      token="test-token"
      serverUrl="wss://media.example.test"
      onLeave={leave}
      onFailure={jest.fn()}
      onReconnect={rejoined}
    />,
    { wrapper: TooltipProvider }
  );
  const camera = screen.getByRole('button', { name: 'Camera' });
  const microphone = screen.getByRole('button', { name: 'Microphone' });
  expect(screen.getByTestId('room')).toHaveAttribute('data-audio', 'false');
  expect(screen.getByTestId('room')).toHaveAttribute('data-video', 'false');
  expect(screen.getByTestId('room-audio')).toBeInTheDocument();
  expect(camera).toHaveAttribute('aria-pressed', 'false');
  expect(microphone).toHaveAttribute('aria-pressed', 'false');

  await user.click(camera);
  expect(camera).toHaveAttribute('aria-pressed', 'true');
  await user.click(microphone);
  expect(screen.getByRole('alert')).toHaveTextContent('Microphone permission was denied.');
  expect(microphone).toHaveAttribute('aria-pressed', 'false');
  expect(camera).toHaveAttribute('aria-pressed', 'true');

  denyMicrophone = false;
  await user.click(microphone);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(microphone).toHaveAttribute('aria-pressed', 'true');
  await user.click(camera);
  expect(camera).toHaveAttribute('aria-pressed', 'false');
  expect(microphone).toHaveAttribute('aria-pressed', 'true');
  const leaveButton = screen.getByRole('button', { name: 'Leave call' });
  expect(leaveButton.parentElement?.closest('button')).toBeNull();
  await user.click(leaveButton);
  expect(leave).toHaveBeenCalledTimes(1);

  const room = jest.mocked(useRoomContext).mock.results[0]?.value;
  if (!room) throw new Error('Expected the call controls to register a room listener');
  const [event, listener] = jest.mocked(room.on).mock.calls[0];
  expect(event).toBe('reconnected');
  act(() => listener());
  expect(rejoined).toHaveBeenCalledTimes(1);
  unmount();
  expect(room.off).toHaveBeenCalledWith(event, listener);
});

it.each([false, true])('shows side controls on hover and keeps the room mounted on rerender (cameras on: %s)', async (cameraOn) => {
  remoteSpeaking = true;
  camerasOn = cameraOn;
  const user = userEvent.setup();
  const leave = jest.fn();
  const call = (
    <LiveCall
      token="test-token"
      serverUrl="wss://media.example.test"
      onLeave={leave}
      onFailure={jest.fn()}
      onReconnect={jest.fn()}
    />
  );
  const { rerender } = render(call, { wrapper: TooltipProvider });
  const audio = screen.getByTestId('room-audio');
  const stage = screen.getByRole('figure', { name: 'Elena Martin, speaking' }).parentElement!;
  const controls = within(stage).getByRole('group', { name: 'Call controls' });
  expect(controls).toHaveClass('left-2', 'flex-col', 'opacity-0');
  await user.hover(stage);
  expect(controls).toHaveClass('opacity-100');
  await user.unhover(stage);
  expect(controls).toHaveClass('opacity-0');
  expect(within(controls).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
    'Microphone', 'Leave call', 'Camera',
  ]);
  const mainTile = within(stage).getByRole('figure', { name: 'You' });
  const insetTile = within(stage).getByRole('figure', { name: 'Elena Martin, speaking' });
  expect(mainTile).toHaveClass('inset-0');
  expect(insetTile).toHaveClass('top-2', 'right-2', 'w-1/4');
  if (cameraOn) {
    expect(within(mainTile).getByTestId('local-video')).toBeVisible();
    expect(within(insetTile).getByTestId('remote-video')).toBeVisible();
  } else {
    expect(mainTile).toHaveTextContent('AR');
    expect(insetTile).toHaveTextContent('EM');
  }
  await user.click(within(controls).getByRole('button', { name: 'Microphone' }));
  expect(within(controls).getByRole('button', { name: 'Microphone' })).toHaveAttribute('aria-pressed', 'true');
  const room = screen.getByTestId('room');
  rerender(cloneElement(call, { onReconnect: jest.fn() }));
  expect(screen.getByTestId('room')).toBe(room);
  expect(screen.getByTestId('room-audio')).toBe(audio);
  expect(within(controls).getByRole('button', { name: 'Microphone' })).toHaveAttribute('aria-pressed', 'true');
  remoteJoined = false;
  rerender(cloneElement(call, { onReconnect: jest.fn() }));
  expect(within(stage).getByRole('status')).toHaveTextContent('Waiting for the other participant');
  expect(screen.getByTestId('room-audio')).toBe(audio);
  remoteJoined = true;
  await user.click(within(controls).getByRole('button', { name: 'Leave call' }));
  expect(leave).toHaveBeenCalledTimes(1);
  camerasOn = false;
  remoteSpeaking = false;
});
