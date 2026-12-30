import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';

const WIDTH = 640;
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

function problemText(err: unknown): string {
  // Browsers hide the camera completely on pages without https.
  if (!window.isSecureContext) return t('The camera needs a safe (https) address');
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return t('Allow the camera for this page in your browser');
  if (name === 'NotFoundError') return t('No camera found');
  return t('The camera could not start. Close other apps that use it.');
}

/** A live camera for a <video>. It stops when the page or window closes. */
export function useCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let closed = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (closed) return stop();
        video.current!.srcObject = stream;
        await video.current!.play();
        setProblem(null);
        setReady(true);
      } catch (err) {
        if (!closed) setProblem(problemText(err));
      }
    };
    start();
    return () => {
      closed = true;
      setReady(false);
      stop();
    };
  }, [facing]);

  /** Takes photos as the camera sees them. Only the picture on the screen is mirrored. */
  const takePhotos = async (count: number, gap: number): Promise<string[]> => {
    const source = video.current!;
    const vw = source.videoWidth || WIDTH;
    const vh = source.videoHeight || Math.round(WIDTH * 0.75);
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(WIDTH, vw);
    canvas.height = Math.max(1, Math.round((canvas.width * vh) / vw));
    const photos: string[] = [];
    for (let i = 0; i < count; i++) {
      if (i > 0) await wait(gap);
      canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
      photos.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    }
    return photos;
  };

  return {
    video,
    ready,
    problem,
    isMirrored: facing === 'user',
    switchCamera: () => setFacing(facing === 'user' ? 'environment' : 'user'),
    takePhotos,
  };
}
