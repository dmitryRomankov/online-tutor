import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LiveCall } from './live-call';

let denyMicrophone = true;

jest.mock('livekit-client', () => ({
  ConnectionState: { Connected: 'connected' },
  DisconnectReason: { CLIENT_INITIATED: 1 },
  Track: { Source: { Camera: 'camera', Microphone: 'microphone' } },
}));

jest.mock('@livekit/components-react', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  return {
    LiveKitRoom: ({
      children,
      audio,
      video,
    }: {
      children: ReactNode;
      audio: boolean;
      video: boolean;
    }) => (
      <div data-testid="room" data-audio={audio} data-video={video}>
        {children}
      </div>
    ),
    RoomAudioRenderer: () => <div data-testid="room-audio" />,
    StartAudio: () => <button>Enable audio playback</button>,
    useConnectionState: () => 'connected',
    useTracks: () => [],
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
  render(
    <LiveCall
      token="test-token"
      serverUrl="wss://media.example.test"
      onLeave={leave}
      onFailure={jest.fn()}
    />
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
  await user.click(screen.getByRole('button', { name: 'Leave call' }));
  expect(leave).toHaveBeenCalledTimes(1);
});
