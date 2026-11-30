export function deviceErrorMessage(error: unknown, device: string) {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined;
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return `${device} permission was denied. Allow access in your browser settings and try again.`;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return `No ${device.toLowerCase()} was found. Connect one and try again.`;
    case 'NotReadableError':
    case 'TrackStartError':
      return `${device} is unavailable. Close other apps using it and try again.`;
    default:
      return `${device} could not be started. You can stay in the classroom and try again.`;
  }
}
