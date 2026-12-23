/**
 * Lightweight browser gameplay recorder using getDisplayMedia + MediaRecorder.
 * Saves a downloadable .webm clip with zero external dependencies.
 */
export interface RecorderCallbacks {
  onStateChange: (recording: boolean, elapsedSec: number) => void;
  onError: (message: string) => void;
  onSaved: (filename: string) => void;
}

export class GameplayRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private timer: number | null = null;
  private startedAt = 0;
  private cb: RecorderCallbacks;

  constructor(cb: RecorderCallbacks) {
    this.cb = cb;
  }

  get isRecording(): boolean {
    return this.mediaRecorder !== null && this.mediaRecorder.state === 'recording';
  }

  get elapsedSeconds(): number {
    if (!this.isRecording) return 0;
    return Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000));
  }

  static isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getDisplayMedia) &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  async toggle(): Promise<void> {
    if (this.isRecording) {
      this.stop();
      return;
    }
    await this.start();
  }

  async start(): Promise<void> {
    if (this.isRecording) return;
    if (!GameplayRecorder.isSupported()) {
      this.cb.onError('Use your device Screen Record here');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false,
      });

      const mimeType = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ].find((m) => MediaRecorder.isTypeSupported(m));

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      this.stream = stream;
      this.mediaRecorder = recorder;
      this.chunks = [];
      this.startedAt = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: recorder.mimeType || 'video/webm' });
        this.cleanup();
        if (blob.size > 0) {
          const filename = `blockthem-${Date.now()}.webm`;
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 4000);
          this.cb.onSaved(filename);
        }
        this.cb.onStateChange(false, 0);
      };

      // Stop cleanly if user clicks the browser's "Stop sharing" button
      const videoTrack = stream.getVideoTracks()[0];
      videoTrack?.addEventListener('ended', () => {
        if (this.isRecording) this.stop();
      });

      recorder.start(250);
      this.cb.onStateChange(true, 0);
      this.timer = window.setInterval(() => {
        this.cb.onStateChange(true, this.elapsedSeconds);
      }, 1000);
    } catch (err) {
      this.cleanup();
      const name = err instanceof DOMException ? err.name : '';
      if (name !== 'NotAllowedError' && name !== 'AbortError') {
        this.cb.onError('Could not start recording');
      }
      this.cb.onStateChange(false, 0);
    }
  }

  stop(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        this.cleanup();
        this.cb.onStateChange(false, 0);
      }
    } else {
      this.cleanup();
      this.cb.onStateChange(false, 0);
    }
  }

  private cleanup(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
  }
}
