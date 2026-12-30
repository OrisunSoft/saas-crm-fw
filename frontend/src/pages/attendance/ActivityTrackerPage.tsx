import React, { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import {
  CheckCircle2,
  Mic,
  Monitor,
  MonitorOff,
  PhoneCall,
  Play,
  ShieldCheck,
  Smartphone,
  Square,
  Upload,
} from 'lucide-react';

interface ConsentState {
  consentGiven: boolean;
  appUsageAllowed: boolean;
  callRecordingAllowed: boolean;
  trackingActive: boolean;
  consentedAt: string | null;
  stoppedAt: string | null;
}

interface AppUsageRow {
  id: number;
  app_name: string;
  package_name: string | null;
  category: 'SOCIAL' | 'VIDEO' | 'WORK' | 'OTHER';
  minutes_spent: number;
  log_date: string;
}

interface SalesCallRow {
  id: number;
  customer_name: string | null;
  phone_number: string;
  call_direction: 'OUTBOUND' | 'INBOUND';
  duration_seconds: number;
  started_at: string | null;
  ended_at: string | null;
  outcome: string | null;
  notes: string | null;
  recording_file: string | null;
  recorded_at: string;
}

function resolveMediaUrl(filePath: string | null): string | null {
  if (!filePath) return null;
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const apiBase = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  return apiBase ? `${apiBase}${filePath}` : filePath;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ActivityTrackerPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [savingConsent, setSavingConsent] = useState(false);

  const [consent, setConsent] = useState<ConsentState>({
    consentGiven: false,
    appUsageAllowed: true,
    callRecordingAllowed: true,
    trackingActive: false,
    consentedAt: null,
    stoppedAt: null,
  });
  const [consentChecked, setConsentChecked] = useState(false);
  const [appUsageAllowed, setAppUsageAllowed] = useState(true);
  const [callRecordingAllowed, setCallRecordingAllowed] = useState(true);

  const [appUsage, setAppUsage] = useState<AppUsageRow[]>([]);
  const [salesCalls, setSalesCalls] = useState<SalesCallRow[]>([]);

  // Sales Call Recorder state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [callStartedAt, setCallStartedAt] = useState<string | null>(null);
  const [callEndedAt, setCallEndedAt] = useState<string | null>(null);
  const callStartMsRef = useRef<number | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [uploadingCall, setUploadingCall] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [callDirection, setCallDirection] = useState<'OUTBOUND' | 'INBOUND'>('OUTBOUND');
  const [outcome, setOutcome] = useState('Connected');
  const [notes, setNotes] = useState('');

  // "Start Sales Today" auto-record & dual-voice state
  const [salesTodayActive, setSalesTodayActive] = useState(false);
  const [autoRecordOnVoice, setAutoRecordOnVoice] = useState(true);
  const [dualVoiceEnabled, setDualVoiceEnabled] = useState(false);
  const vadTimerRef = useRef<number | null>(null);
  const vadStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sysAudioStreamRef = useRef<MediaStream | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // 10-second Ephemeral Screen Snapshot state (zero storage)
  const [screenSharing, setScreenSharing] = useState(false);
  const [lastSnapshotUrl, setLastSnapshotUrl] = useState<string | null>(null);
  const [lastSnapshotAt, setLastSnapshotAt] = useState<string | null>(null);
  const [nextShotIn, setNextShotIn] = useState(10);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const canUseDisplayMedia =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');

  const detectDeviceType = () => {
    if (typeof navigator === 'undefined') return 'DESKTOP';
    const ua = navigator.userAgent || '';
    if (/ipad|tablet/i.test(ua)) return 'TABLET';
    if (/android|iphone|mobile/i.test(ua)) return 'MOBILE';
    return 'LAPTOP';
  };

  const stopScreenSharing = async (notifyServer = true) => {
    if (screenTimerRef.current) {
      window.clearInterval(screenTimerRef.current);
      screenTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setScreenSharing(false);
    setNextShotIn(10);
    if (notifyServer) {
      try {
        await api.delete('/activity-tracker/screen-snapshot');
      } catch {
        // ignore cleanup errors
      }
    }
  };

  const captureAndSendSnapshot = async () => {
    const video = screenVideoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const maxW = 1280;
    const scale = Math.min(1, maxW / video.videoWidth);
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const imageDataUrl = canvas.toDataURL('image/jpeg', 0.62);
    try {
      await api.post('/activity-tracker/screen-snapshot', {
        imageDataUrl,
        deviceType: detectDeviceType(),
      });
      setLastSnapshotUrl(imageDataUrl);
      setLastSnapshotAt(new Date().toLocaleTimeString());
      setNextShotIn(10);
    } catch {
      // keep silent on transient errors
    }
  };

  // Unified 10s Screen Share: on Desktop/Laptop opens Zoom-style "Entire Screen" picker so work outside
  // the browser is also visible; on Mobile browsers without getDisplayMedia, falls back to Self Screen Snapshot.
  const startUnifiedScreenShare = async () => {
    if (!consent.trackingActive) {
      toast('Please click "Start Tracking" above first.', 'error');
      return;
    }
    if (canUseDisplayMedia) {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          // Prefer Entire Screen so apps outside the browser are captured cleanly
          video: { displaySurface: 'monitor', frameRate: { ideal: 1, max: 2 } } as MediaTrackConstraints,
          audio: false,
        });
        screenStreamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            void stopScreenSharing(true);
          };
        }
        const video = screenVideoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        setScreenSharing(true);
        setNextShotIn(10);
        window.setTimeout(() => {
          void captureAndSendSnapshot();
        }, 400);
        screenTimerRef.current = window.setInterval(() => {
          void captureAndSendSnapshot();
        }, 10_000);
        countdownTimerRef.current = window.setInterval(() => {
          setNextShotIn((prev) => (prev <= 1 ? 10 : prev - 1));
        }, 1000);
        toast('Full-device screen sharing started (10s snapshots, works outside browser too).', 'success');
        return;
      } catch (err) {
        // If user explicitly cancelled the screen picker, do not silently fall back
        const name = typeof err === 'object' && err !== null && 'name' in err ? String((err as { name?: unknown }).name) : '';
        if (name === 'NotAllowedError' || name === 'AbortError') {
          toast('Screen share cancelled. Choose "Entire Screen" in the popup to share apps outside the browser.', 'info');
          return;
        }
      }
    }
    await startSelfScreenSharing();
  };

  const startSelfScreenSharing = async () => {
    if (!consent.trackingActive) {
      toast('Please click "Start Tracking" above first.', 'error');
      return;
    }
    const captureSelf = async () => {
      try {
        const { default: html2canvas } = await import('html2canvas');
        const target = document.getElementById('root') || document.body;
        const rawCanvas = await html2canvas(target, {
          scale: 0.45,
          useCORS: true,
          logging: false,
          backgroundColor: '#f8fafc',
          windowWidth: document.documentElement.clientWidth,
          windowHeight: window.innerHeight,
          height: window.innerHeight,
          y: window.scrollY,
        });
        const imageDataUrl = rawCanvas.toDataURL('image/jpeg', 0.52);
        await api.post('/activity-tracker/screen-snapshot', {
          imageDataUrl,
          deviceType: detectDeviceType(),
        });
        setLastSnapshotUrl(imageDataUrl);
        setLastSnapshotAt(new Date().toLocaleTimeString());
        setNextShotIn(10);
      } catch {
        // ignore transient capture errors
      }
    };

    await stopScreenSharing(false);
    setScreenSharing(true);
    setNextShotIn(10);
    await captureSelf();
    screenTimerRef.current = window.setInterval(() => {
      void captureSelf();
    }, 10_000);
    countdownTimerRef.current = window.setInterval(() => {
      setNextShotIn((prev) => (prev <= 1 ? 10 : prev - 1));
    }, 1000);
    toast('Self Screen Snapshot (every 10s) started — works on mobile & desktop.', 'success');
  };

  const startScreenSharing = async () => {
    if (!consent.trackingActive) {
      toast('Please click "Start Tracking" above first.', 'error');
      return;
    }
    if (!canUseDisplayMedia) {
      toast('Your mobile browser does not support live screen capture. Use a laptop/desktop browser or upload a screenshot.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 1, max: 2 } },
        audio: false,
      });
      screenStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          void stopScreenSharing(true);
        };
      }
      const video = screenVideoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      setScreenSharing(true);
      setNextShotIn(10);
      window.setTimeout(() => {
        void captureAndSendSnapshot();
      }, 400);
      screenTimerRef.current = window.setInterval(() => {
        void captureAndSendSnapshot();
      }, 10_000);
      countdownTimerRef.current = window.setInterval(() => {
        setNextShotIn((prev) => (prev <= 1 ? 10 : prev - 1));
      }, 1000);
      toast('10-second screen snapshot sharing started (zero storage).', 'success');
    } catch (err) {
      toast(`Screen share cancelled or blocked: ${errorMessage(err)}`, 'error');
    }
  };

  const handleMobileSnapshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!consent.trackingActive) {
      toast('Please click "Start Tracking" above first.', 'error');
      return;
    }
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = async () => {
      const maxW = 960;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.55);
        try {
          await api.post('/activity-tracker/screen-snapshot', {
            imageDataUrl,
            deviceType: detectDeviceType(),
          });
          setLastSnapshotUrl(imageDataUrl);
          setLastSnapshotAt(new Date().toLocaleTimeString());
          toast('Mobile screen snapshot sent to Admin (RAM-only, zero storage).', 'success');
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      }
      URL.revokeObjectURL(objUrl);
    };
    img.src = objUrl;
  };

  const loadStatus = async () => {
    try {
      const { data } = await api.get('/activity-tracker/my-status');
      if (data.consent) {
        setConsent(data.consent);
        setConsentChecked(Boolean(data.consent.consentGiven));
        setAppUsageAllowed(data.consent.trackingActive ? Boolean(data.consent.appUsageAllowed) : true);
        setCallRecordingAllowed(
          data.consent.trackingActive ? Boolean(data.consent.callRecordingAllowed) : true
        );
      }
      setAppUsage(data.appUsage || []);
      setSalesCalls(data.salesCalls || []);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
      if (screenTimerRef.current) window.clearInterval(screenTimerRef.current);
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleToggleTracking = async (start: boolean) => {
    if (start && !consentChecked) {
      toast('Please read the disclosure and tick the consent checkbox first.', 'error');
      return;
    }
    setSavingConsent(true);
    try {
      await api.post('/activity-tracker/consent', {
        trackingActive: start,
        consentGiven: consentChecked,
        appUsageAllowed,
        callRecordingAllowed,
      });
      if (!start) {
        await stopScreenSharing(true);
        stopSalesToday();
      }
      toast(start ? 'Tracking started with your consent.' : 'Tracking stopped.', 'success');
      await loadStatus();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSavingConsent(false);
    }
  };

  const stopSalesToday = () => {
    if (vadTimerRef.current) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (vadStreamRef.current) {
      vadStreamRef.current.getTracks().forEach((t) => t.stop());
      vadStreamRef.current = null;
    }
    if (sysAudioStreamRef.current) {
      sysAudioStreamRef.current.getTracks().forEach((t) => t.stop());
      sysAudioStreamRef.current = null;
    }
    setSalesTodayActive(false);
    setDualVoiceEnabled(false);
  };

  const startSalesToday = async () => {
    if (!consent.trackingActive || !consent.callRecordingAllowed) {
      toast('Enable "Start Tracking" with Call Recording allowed first.', 'error');
      return;
    }
    setSalesTodayActive(true);
    if (autoRecordOnVoice && !recording) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        vadStreamRef.current = mic;
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(mic);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        vadTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((s, v) => s + v, 0) / data.length;
          // Auto-trigger recording when clear voice/call audio is detected
          if (avg > 24 && !mediaRecorderRef.current) {
            if (vadTimerRef.current) {
              window.clearInterval(vadTimerRef.current);
              vadTimerRef.current = null;
            }
            if (vadStreamRef.current) {
              vadStreamRef.current.getTracks().forEach((t) => t.stop());
              vadStreamRef.current = null;
            }
            void ctx.close().catch(() => {});
            void startRecording();
          }
        }, 500);
      } catch {
        // Microphone listener optional; manual/tel-click auto-record still works
      }
    }
    toast('Sales Today Mode active! Calls will auto-record when started or voice is detected.', 'success');
  };

  const startRecording = async (captureSystemAudio = false) => {
    if (!consent.trackingActive || !consent.callRecordingAllowed) {
      toast('Enable "Start Tracking" with Call Recording allowed first.', 'error');
      return;
    }
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });

      let finalStream: MediaStream = micStream;
      let sysStream: MediaStream | null = sysAudioStreamRef.current;

      if (captureSystemAudio && !sysStream && canUseDisplayMedia) {
        try {
          sysStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
          // Keep audio track; stop unneeded video track if only mixing audio
          sysStream.getVideoTracks().forEach((t) => t.stop());
          sysAudioStreamRef.current = sysStream;
          setDualVoiceEnabled(sysStream.getAudioTracks().length > 0);
        } catch {
          sysStream = null;
        }
      }

      if (sysStream && sysStream.getAudioTracks().length > 0) {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const dest = ctx.createMediaStreamDestination();
        ctx.createMediaStreamSource(micStream).connect(dest);
        ctx.createMediaStreamSource(sysStream).connect(dest);
        finalStream = dest.stream;
      }

      streamRef.current = micStream;
      const micTrack = micStream.getAudioTracks()[0];
      if (micTrack) {
        micTrack.onmute = () => {
          toast(
            'Phone OS muted the browser mic because a cellular SIM call started. On mobile, use the Android Companion App for active SIM call recording.',
            'info'
          );
        };
      }
      const recorder = new MediaRecorder(finalStream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioBlob(blob);
        if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
        setAudioPreviewUrl(URL.createObjectURL(blob));
        micStream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        mediaRecorderRef.current = null;
        if (audioCtxRef.current) {
          void audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      const nowIso = new Date().toISOString();
      callStartMsRef.current = Date.now();
      setCallStartedAt(nowIso);
      setCallEndedAt(null);
      setAudioBlob(null);
      setRecordSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        if (callStartMsRef.current) {
          setRecordSeconds(Math.max(0, Math.round((Date.now() - callStartMsRef.current) / 1000)));
        } else {
          setRecordSeconds((s) => s + 1);
        }
      }, 1000);
    } catch (err) {
      toast(`Microphone access error: ${errorMessage(err)}`, 'error');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (callStartMsRef.current) {
      setRecordSeconds(Math.max(1, Math.round((Date.now() - callStartMsRef.current) / 1000)));
    }
    setCallEndedAt(new Date().toISOString());
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const uploadSalesCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber.trim()) {
      toast('Phone number is required', 'error');
      return;
    }
    setUploadingCall(true);
    try {
      const formData = new FormData();
      formData.append('phoneNumber', phoneNumber.trim());
      if (customerName.trim()) formData.append('customerName', customerName.trim());
      formData.append('callDirection', callDirection);
      formData.append('durationSeconds', String(recordSeconds));
      if (callStartedAt) formData.append('startedAt', callStartedAt);
      formData.append('endedAt', callEndedAt || new Date().toISOString());
      if (outcome) formData.append('outcome', outcome);
      if (notes.trim()) formData.append('notes', notes.trim());
      if (audioBlob) {
        formData.append('audio', audioBlob, `sales-call-${Date.now()}.webm`);
      }

      await api.post('/activity-tracker/sales-calls', formData);
      toast('Sales call saved & synced to Admin Monitor.', 'success');
      setCustomerName('');
      setPhoneNumber('');
      setNotes('');
      setRecordSeconds(0);
      setCallStartedAt(null);
      setCallEndedAt(null);
      callStartMsRef.current = null;
      setAudioBlob(null);
      if (audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
        setAudioPreviewUrl(null);
      }
      await loadStatus();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setUploadingCall(false);
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading activity tracker...</div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Call & App Activity Tracker"
        subtitle="Consent-first work tracking. Monitoring only runs after you read the instructions and click Start Tracking."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Consent & Start/Stop Card */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-slate-900" />
              <h2 className="font-semibold text-slate-900">Employee Consent & Tracking Control</h2>
            </div>
            <Badge variant={consent.trackingActive ? 'emerald' : 'slate'}>
              {consent.trackingActive ? 'Tracking Active' : 'Tracking Stopped'}
            </Badge>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-slate-900">Tracking Disclosure & Instructions:</p>
            <p>1. When active, your company Admin can view your daily app usage minutes (Instagram, Facebook, YouTube, Work apps) synced from your Android companion app.</p>
            <p>2. Sales calls you record in the Sales Call Recorder below are securely uploaded to your company&apos;s Admin Monitor.</p>
            <p>3. You remain in full control: nothing is uploaded unless you tap <strong>Start Tracking</strong>, and you can tap <strong>Stop Tracking</strong> anytime.</p>
          </div>

          <div className="space-y-2.5 text-sm">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={appUsageAllowed}
                onChange={(e) => setAppUsageAllowed(e.target.checked)}
                disabled={consent.trackingActive}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>Allow App Usage Time Tracking (Instagram, Facebook, YouTube, Work Apps)</span>
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={callRecordingAllowed}
                onChange={(e) => setCallRecordingAllowed(e.target.checked)}
                disabled={consent.trackingActive}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>Allow Sales Call Recording &amp; Call Log Sync</span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-slate-100">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                disabled={consent.trackingActive}
                className="mt-1 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="text-xs text-slate-700 font-medium">
                I have read the instructions above and give explicit permission to start activity &amp; sales call tracking.
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {!consent.trackingActive ? (
              <button
                type="button"
                onClick={() => handleToggleTracking(true)}
                disabled={savingConsent}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                <Play className="w-4 h-4" />
                {savingConsent ? 'Starting...' : 'Start Tracking'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleToggleTracking(false)}
                disabled={savingConsent}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                <Square className="w-4 h-4" />
                {savingConsent ? 'Stopping...' : 'Stop Tracking'}
              </button>
            )}
            {consent.consentedAt && (
              <span className="text-xs text-slate-500 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Last consented: {new Date(consent.consentedAt).toLocaleString()}
              </span>
            )}
          </div>
        </Card>

        {/* Sales Call Recorder Card */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-5 h-5 text-slate-900" />
              <h2 className="font-semibold text-slate-900">Sales Call Recorder</h2>
            </div>
            <div className="flex items-center gap-2">
              {dualVoiceEnabled && <Badge variant="emerald">Dual Voice (Mic + Audio)</Badge>}
              <span className="font-mono text-sm font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">
                {formatDuration(recordSeconds)}
              </span>
            </div>
          </div>

          {/* Start Sales Today Bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <p className="text-xs font-semibold text-slate-900">
                {salesTodayActive ? 'Sales Today Mode: ACTIVE (Auto-Record Ready)' : 'Sales Today Mode'}
              </p>
              <p className="text-[11px] text-slate-500">
                Auto-starts recording when you place/answer a call or when voice starts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRecordOnVoice}
                  onChange={(e) => setAutoRecordOnVoice(e.target.checked)}
                  disabled={salesTodayActive}
                  className="rounded border-slate-300 text-slate-900"
                />
                Auto-record on voice
              </label>
              {!salesTodayActive ? (
                <button
                  type="button"
                  onClick={startSalesToday}
                  disabled={!consent.trackingActive || !consent.callRecordingAllowed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start Sales Today
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopSalesToday}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700"
                >
                  <Square className="w-3.5 h-3.5" />
                  End Sales Day
                </button>
              )}
            </div>
          </div>

          <form onSubmit={uploadSalesCall} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Customer / Lead Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Rajesh Sharma"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Call Direction</label>
                <select
                  value={callDirection}
                  onChange={(e) => setCallDirection(e.target.value as 'OUTBOUND' | 'INBOUND')}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="OUTBOUND">Outbound Sales Call</option>
                  <option value="INBOUND">Inbound Client Call</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Call Outcome</label>
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="Connected">Connected</option>
                  <option value="Interested">Interested / Demo Scheduled</option>
                  <option value="Follow Up">Follow Up Required</option>
                  <option value="Closed Won">Closed Won</option>
                  <option value="No Answer">No Answer / Busy</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Call Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Key points discussed with client..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {!recording ? (
                <>
                  <button
                    type="button"
                    onClick={() => startRecording(false)}
                    disabled={!consent.trackingActive || !consent.callRecordingAllowed}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-medium hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Mic className="w-4 h-4 text-red-600" />
                    Record Mic
                  </button>
                  {canUseDisplayMedia && (
                    <button
                      type="button"
                      onClick={() => startRecording(true)}
                      disabled={!consent.trackingActive || !consent.callRecordingAllowed}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-medium hover:bg-slate-50 disabled:opacity-40"
                      title="Mixes your microphone + customer voice from browser/softphone audio"
                    >
                      <PhoneCall className="w-4 h-4 text-emerald-600" />
                      Record Both Voices
                    </button>
                  )}
                  {phoneNumber.trim() && (
                    <a
                      href={`tel:${phoneNumber.trim()}`}
                      onClick={() => {
                        if (!recording && consent.trackingActive && consent.callRecordingAllowed) {
                          void startRecording(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-sm font-medium hover:bg-emerald-100"
                    >
                      <PhoneCall className="w-4 h-4" />
                      Call &amp; Auto-Record
                    </a>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700"
                >
                  <Square className="w-4 h-4" />
                  Stop Recording
                </button>
              )}

              <button
                type="submit"
                disabled={uploadingCall || recording || !consent.trackingActive || !consent.callRecordingAllowed}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-40"
              >
                <Upload className="w-4 h-4" />
                {uploadingCall ? 'Uploading...' : 'Save & Upload Call'}
              </button>
            </div>

            {audioPreviewUrl && (
              <div className="pt-2">
                <p className="text-xs text-slate-500 mb-1">Recorded Audio Preview:</p>
                <audio controls src={audioPreviewUrl} className="w-full h-9" />
              </div>
            )}
          </form>
        </Card>
      </div>

      {/* 10-Second Ephemeral Screen Snapshot Sharing (Zero Storage) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Monitor className="w-5 h-5 text-slate-900" />
            <div>
              <h2 className="font-semibold text-slate-900">Work Screen Snapshot (Every 10 Seconds · Zero Storage)</h2>
              <p className="text-xs text-slate-500">
                Sends a compressed snapshot every 10s to Admin Monitor in RAM only — never saved to disk or database.
              </p>
            </div>
          </div>
          <Badge variant={screenSharing ? 'emerald' : 'slate'}>
            {screenSharing ? `Sharing · Next in ${nextShotIn}s` : 'Not Sharing'}
          </Badge>
        </div>

        <video ref={screenVideoRef} muted playsInline className="hidden" />

        <div className="flex flex-wrap items-center gap-3">
          {!screenSharing ? (
            <button
              type="button"
              onClick={startUnifiedScreenShare}
              disabled={!consent.trackingActive}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-40"
            >
              <Monitor className="w-4 h-4" />
              Share Screen (10s)
            </button>
          ) : (
            <button
              type="button"
              onClick={() => stopScreenSharing(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700"
            >
              <MonitorOff className="w-4 h-4" />
              Stop Screen Snapshot
            </button>
          )}
          {lastSnapshotAt && (
            <span className="text-xs text-slate-500">Last snapshot sent at {lastSnapshotAt}</span>
          )}
        </div>

        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-slate-700">
              Screen Preview ({detectDeviceType() === 'MOBILE' ? '9:16 Mobile' : '16:9 Rectangle'} · RAM-only)
            </p>
            {lastSnapshotAt && (
              <span className="text-[11px] text-slate-500">Updated {lastSnapshotAt}</span>
            )}
          </div>
          <div
            className={
              detectDeviceType() === 'MOBILE'
                ? 'w-44 aspect-[9/16] mx-auto rounded-md border border-slate-300 bg-slate-950 overflow-hidden flex items-center justify-center relative'
                : 'w-full max-w-2xl aspect-video rounded-md border border-slate-300 bg-slate-950 overflow-hidden flex items-center justify-center relative'
            }
          >
            {lastSnapshotUrl ? (
              <img
                src={lastSnapshotUrl}
                alt="Latest screen snapshot"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-center px-4 text-xs text-slate-400">
                <Monitor className="w-7 h-7 mx-auto mb-1.5 text-slate-500" />
                <p>16:9 Rectangular Screen Preview</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Click &ldquo;Start 10s Screen Snapshot&rdquo; above to share your screen every 10 seconds.
                </p>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Today's App Usage + Recent Sales Calls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Today&apos;s App Usage (My Device)</h3>
            <span className="text-xs text-slate-500">{appUsage.length} apps</span>
          </div>
          {appUsage.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No app usage logs synced today yet. Android companion syncs usage to <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">/api/activity-tracker/app-usage</code> when tracking is active.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {appUsage.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium text-slate-900">{a.app_name}</p>
                    <p className="text-xs text-slate-500">{a.package_name || a.category}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={a.category === 'WORK' ? 'emerald' : a.category === 'SOCIAL' || a.category === 'VIDEO' ? 'amber' : 'slate'}>
                      {a.category}
                    </Badge>
                    <span className="font-semibold text-slate-900">{a.minutes_spent} min</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">My Recorded Sales Calls</h3>
            <span className="text-xs text-slate-500">{salesCalls.length} recent</span>
          </div>
          {salesCalls.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No sales calls recorded yet.</p>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              {salesCalls.map((c) => {
                const src = resolveMediaUrl(c.recording_file);
                return (
                  <div key={c.id} className="rounded-xl border border-slate-200 p-3 space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">
                          {c.customer_name || 'Unknown Lead'} · {c.phone_number}
                        </p>
                        <p className="text-xs text-slate-500">
                          {c.call_direction} · {formatDuration(c.duration_seconds)} · {c.outcome || 'Logged'}
                        </p>
                      </div>
                      <span className="text-xs text-slate-400">
                        {new Date(c.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {c.notes && <p className="text-xs text-slate-600">{c.notes}</p>}
                    {src && <audio controls src={src} className="w-full h-8" />}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Android & iOS Mobile App Note */}
      <Card className="p-4 bg-slate-50 border-slate-200">
        <div className="flex items-start gap-3">
          <Smartphone className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" />
          <div className="text-xs text-slate-600 space-y-1 leading-relaxed">
            <p className="font-semibold text-slate-900">Mobile App Compatibility (Android &amp; iPhone/iOS):</p>
            <p>
              <strong>iPhone &amp; Android (PWA):</strong> Install Founders Workplace from your browser (&ldquo;Add to Home Screen&rdquo; / &ldquo;Install App&rdquo;) to use the Sales Call Recorder, Attendance, and Live Tracking safely without app-store risk.
            </p>
            <p>
              <strong>Android App Usage (Instagram / Facebook / YouTube):</strong> Android allows a native companion APK using <code className="bg-white px-1 rounded border border-slate-200">UsageStatsManager</code> (<code className="bg-white px-1 rounded border border-slate-200">PACKAGE_USAGE_STATS</code>) to sync app minutes to <code className="bg-white px-1 rounded border border-slate-200">POST /api/activity-tracker/app-usage</code>. Note: Apple iOS does not support <code className="bg-white px-1 rounded border border-slate-200">.apk</code> files and restricts third-party apps from reading other apps&apos; screen time.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
