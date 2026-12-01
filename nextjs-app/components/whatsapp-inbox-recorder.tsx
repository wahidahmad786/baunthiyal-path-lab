'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, X } from 'lucide-react';
import {
  recorderMaxBytes,
  recorderMaxSeconds,
  voiceRecorderFormat,
  voiceRecordingFile,
} from './whatsapp-inbox-recorder-media';
import styles from './whatsapp-inbox-recorder.module.css';

type Props = {
  onRecorded: (file: File) => void;
  onCancel?: () => void;
  disabled?: boolean;
};
type Phase = 'ready' | 'permission' | 'recording' | 'preparing';
type Capture = {
  stream?: MediaStream;
  monoStream?: MediaStream;
  context?: AudioContext;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setInterval>;
  started: number;
  stopping: boolean;
};

function releaseStream(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function releaseCapture(capture: Capture) {
  releaseStream(capture.stream);
  releaseStream(capture.monoStream);
  const context = capture.context;
  capture.stream = capture.monoStream = undefined;
  capture.context = undefined;
  if (context && context.state !== 'closed') void context.close().catch(() => {});
}

function dispose(capture?: Capture | null) {
  if (!capture) return;
  if (capture.timer) clearInterval(capture.timer);
  try {
    const recorder = capture.recorder;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  } catch {
    // A browser can stop the recorder as its input ends.
  } finally {
    releaseCapture(capture);
  }
}

function micError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
      return 'Microphone permission was not granted. Allow it in your browser or attach a saved audio file.';
    if (error.name === 'NotFoundError' || error.name === 'NotReadableError')
      return 'The microphone is unavailable. Check your device or attach a saved audio file.';
  }
  return 'Recording could not start. You can attach a saved audio file instead.';
}

export default function InboxVoiceRecorder({ onRecorded, onCancel, disabled = false }: Props) {
  const [format, setFormat] = useState<string | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>('ready');
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState('');
  const session = useRef<Capture | null>(null);
  const emit = useRef(onRecorded);
  emit.current = onRecorded;

  useEffect(() => {
    setFormat(
      window.isSecureContext &&
        typeof MediaRecorder !== 'undefined' &&
        typeof MediaRecorder.isTypeSupported === 'function' &&
        typeof navigator.mediaDevices?.getUserMedia === 'function'
        ? voiceRecorderFormat((type) => MediaRecorder.isTypeSupported(type)) || null
        : null,
    );
    const close = () => {
      const current = session.current;
      session.current = null;
      dispose(current);
    };
    const abandon = () => {
      if (!session.current) return;
      close();
      setPhase('ready');
      setProblem(
        'Recording stopped when you left this tab. Start again or attach a saved audio file.',
      );
    };
    const hide = () => {
      if (document.hidden) abandon();
    };
    window.addEventListener('pagehide', abandon);
    document.addEventListener('visibilitychange', hide);
    return () => {
      close();
      window.removeEventListener('pagehide', abandon);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  useEffect(() => {
    if (!disabled || !session.current) return;
    const capture = session.current;
    session.current = null;
    dispose(capture);
    setPhase('ready');
  }, [disabled]);

  function stop(capture: Capture) {
    if (session.current !== capture || capture.stopping) return;
    const recorder = capture.recorder;
    if (!recorder || recorder.state === 'inactive') return;
    capture.stopping = true;
    if (capture.timer) clearInterval(capture.timer);
    setPhase('preparing');
    try {
      recorder.stop();
    } catch {
      session.current = null;
      setPhase('ready');
      setProblem('Recording could not be stopped cleanly. Please try again.');
    } finally {
      releaseCapture(capture);
    }
  }

  async function start() {
    if (!format || disabled || session.current) return;
    const capture: Capture = { started: 0, stopping: false };
    session.current = capture;
    setProblem('');
    setSeconds(0);
    setPhase('permission');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: { ideal: 1 }, echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (session.current !== capture) {
        releaseStream(stream);
        return;
      }
      capture.stream = stream;
      let input = stream;
      // A stereo microphone can ignore an ideal mono constraint. Downmix before encoding only
      // when the device reports multiple channels. The Opus container is also checked afterwards.
      if (
        format.includes('opus') &&
        (stream.getAudioTracks()[0]?.getSettings().channelCount || 1) > 1
      ) {
        const context = new AudioContext();
        capture.context = context;
        const destination = context.createMediaStreamDestination();
        destination.channelCount = 1;
        capture.monoStream = destination.stream;
        context.createMediaStreamSource(stream).connect(destination);
        let deadline: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            context.resume(),
            new Promise<never>((_, reject) => {
              deadline = setTimeout(() => reject(new Error('Audio setup timed out.')), 5000);
            }),
          ]);
        } finally {
          if (deadline) clearTimeout(deadline);
        }
        if (session.current !== capture) return;
        input = destination.stream;
      }
      const recorder = new MediaRecorder(input, { mimeType: format, audioBitsPerSecond: 48000 });
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      let size = 0;
      const fail = (message: string) => {
        if (session.current !== capture) return;
        session.current = null;
        dispose(capture);
        setPhase('ready');
        setProblem(message);
      };
      recorder.ondataavailable = (event) => {
        if (session.current !== capture || !event.data.size) return;
        size += event.data.size;
        if (size > recorderMaxBytes) {
          fail(
            'This recording is too large. Try a shorter recording or attach a saved audio file.',
          );
          return;
        }
        chunks.push(event.data);
      };
      recorder.onerror = () =>
        fail('The microphone stopped unexpectedly. Try again or attach a saved audio file.');
      recorder.onstop = async () => {
        if (session.current !== capture) return;
        dispose(capture);
        if (!capture.stopping) {
          fail('The microphone stopped unexpectedly. Try again or attach a saved audio file.');
          return;
        }
        try {
          const file = await voiceRecordingFile(
            new Blob(chunks, { type: recorder.mimeType || format }),
          );
          if (session.current !== capture) return;
          session.current = null;
          setPhase('ready');
          setSeconds(0);
          emit.current(file);
        } catch (error) {
          fail(error instanceof Error ? error.message : 'Recording could not be prepared.');
        }
      };
      recorder.start(500);
      capture.started = Date.now();
      capture.timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - capture.started) / 1000);
        setSeconds(Math.min(recorderMaxSeconds, elapsed));
        if (elapsed >= recorderMaxSeconds) stop(capture);
      }, 250);
      setPhase('recording');
    } catch (error) {
      if (session.current !== capture) return;
      session.current = null;
      dispose(capture);
      setPhase('ready');
      setProblem(micError(error));
    }
  }

  function cancel() {
    const current = session.current;
    session.current = null;
    dispose(current);
    setPhase('ready');
    setProblem('');
    setSeconds(0);
    onCancel?.();
  }

  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <section className={styles.recorder} aria-label="Voice recorder">
      <div className={styles.heading}>
        <strong>Record a voice note</strong>
        <button type="button" onClick={cancel} aria-label="Cancel voice recording" title="Cancel">
          <X size={19} aria-hidden="true" />
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {format === null ? (
        <p role="status">Recording is not supported here. You can attach a saved audio file.</p>
      ) : phase === 'permission' ? (
        <p role="status">Allow microphone access to start.</p>
      ) : phase === 'preparing' ? (
        <p role="status">Preparing your recording…</p>
      ) : (
        <div className={styles.actions}>
          {phase === 'recording' ? (
            <>
              <span className={styles.recording} role="status">
                Recording
              </span>
              <span aria-label={'Elapsed time ' + elapsed}>{elapsed}</span>
              <button
                type="button"
                onClick={() => {
                  if (session.current) stop(session.current);
                }}
              >
                <Square size={15} aria-hidden="true" /> Stop
              </button>
            </>
          ) : (
            <>
              <p>Up to 2 minutes. Preview before sending.</p>
              <button type="button" disabled={!format || disabled} onClick={() => void start()}>
                <Mic size={17} aria-hidden="true" /> Start recording
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
