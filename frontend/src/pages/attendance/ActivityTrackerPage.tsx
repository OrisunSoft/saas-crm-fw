import React, { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { startSharerSignaling } from '../../lib/screenShare';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import { CheckCircle2, Laptop, Monitor, MonitorOff, Play, ShieldCheck, Square } from 'lucide-react';

interface ConsentState {
  consentGiven: boolean;
  trackingActive: boolean;
  consentedAt: string | null;
  stoppedAt: string | null;
}

function isMobileOrTablet(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /android|iphone|ipad|ipod|mobile|tablet/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function ActivityTrackerPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [savingConsent, setSavingConsent] = useState(false);

  const [consent, setConsent] = useState<ConsentState>({
    consentGiven: false,
    trackingActive: false,
    consentedAt: null,
    stoppedAt: null,
  });
  const [consentChecked, setConsentChecked] = useState(false);

  const [screenSharing, setScreenSharing] = useState(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const stopWebRtcRef = useRef<(() => void) | null>(null);

  const isMobile = isMobileOrTablet();
  const canShareLaptopScreen =
    !isMobile &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');

  const stopScreenSharing = () => {
    if (stopWebRtcRef.current) {
      stopWebRtcRef.current();
      stopWebRtcRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    setScreenSharing(false);
  };

  const loadStatus = async () => {
    try {
      const { data } = await api.get('/activity-tracker/my-status');
      if (data.consent) {
        setConsent(data.consent);
        setConsentChecked(Boolean(data.consent.consentGiven));
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
    return () => {
      stopScreenSharing();
    };
  }, []);

  useEffect(() => {
    if (screenSharing && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
      void screenVideoRef.current.play().catch(() => {});
    }
  }, [screenSharing]);

  const handleToggleTracking = async (start: boolean) => {
    if (start && !consentChecked) {
      toast('Please read the instructions and tick the consent checkbox first.', 'error');
      return;
    }
    setSavingConsent(true);
    try {
      await api.post('/activity-tracker/consent', {
        trackingActive: start,
        consentGiven: consentChecked,
      });
      if (!start) {
        stopScreenSharing();
      }
      toast(start ? 'Screen sharing permission enabled.' : 'Screen sharing stopped.', 'success');
      await loadStatus();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSavingConsent(false);
    }
  };

  const startLiveLaptopScreenShare = async () => {
    if (!consent.trackingActive) {
      toast('Please click "Start Tracking" first.', 'error');
      return;
    }
    if (!canShareLaptopScreen) {
      toast('Live screen sharing is supported on Laptop / Desktop browsers only.', 'error');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: 'monitor', frameRate: { ideal: 15, max: 30 } } as MediaTrackConstraints,
          audio: false,
        });
      } catch (firstErr) {
        const firstName =
          typeof firstErr === 'object' && firstErr !== null && 'name' in firstErr
            ? String((firstErr as { name?: unknown }).name)
            : '';
        if (firstName === 'NotAllowedError' || firstName === 'AbortError') {
          throw firstErr;
        }
        // Fallback to minimal universal constraints if displaySurface/frameRate is unsupported
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      }
      screenStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopScreenSharing();
        };
      }
      setScreenSharing(true);
      window.requestAnimationFrame(() => {
        const video = screenVideoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch(() => {});
        }
      });
      stopWebRtcRef.current = startSharerSignaling(stream, 'LAPTOP');
      toast('Live screen sharing started (Zoom / Meet style, visible across all OS apps).', 'success');
    } catch (err) {
      const name =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name)
          : '';
      const msg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message)
          : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        toast('Screen share cancelled. Choose "Entire Screen" in the popup to share all work apps.', 'info');
      } else {
        toast(
          `This browser view blocked screen capture (${name || msg || 'unsupported'}). Open this URL in Google Chrome or Edge to share your full laptop screen.`,
          'error'
        );
      }
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading live screen share...</div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Laptop Screen Share"
        subtitle="Zoom / Meet style live screen sharing across your entire computer (both inside and outside this web app) with zero storage."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Consent & Start/Stop Card */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-slate-900" />
              <h2 className="font-semibold text-slate-900">Employee Consent &amp; Control</h2>
            </div>
            <Badge variant={consent.trackingActive ? 'emerald' : 'slate'}>
              {consent.trackingActive ? 'Ready to Share' : 'Stopped'}
            </Badge>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-slate-900">Live Screen Share Instructions:</p>
            <p>1. When you click <strong>Share Live Screen</strong>, select <strong>Entire Screen</strong> in your browser popup so your Admin can view your work across all desktop apps (Excel, Tally, Browser, etc.).</p>
            <p>2. Video streams live peer-to-peer via WebRTC with <strong>zero lag</strong> and <strong>zero disk/database storage</strong>.</p>
            <p>3. You are in full control: click <strong>Stop Sharing</strong> anytime to end the stream immediately.</p>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              disabled={consent.trackingActive}
              className="mt-1 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span className="text-xs text-slate-700 font-medium">
              I have read the instructions above and give explicit permission to share my live laptop screen while active.
            </span>
          </label>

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
                Consented: {new Date(consent.consentedAt).toLocaleString()}
              </span>
            )}
          </div>
        </Card>

        {/* Live Laptop Screen Share Card */}
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Laptop className="w-5 h-5 text-slate-900" />
              <div>
                <h2 className="font-semibold text-slate-900">Laptop Live Screen Share</h2>
                <p className="text-xs text-slate-500">
                  Streams entire screen live (outside browser &amp; across all OS apps).
                </p>
              </div>
            </div>
            <Badge variant={screenSharing ? 'emerald' : 'slate'}>
              {screenSharing ? 'LIVE STREAMING' : 'Not Sharing'}
            </Badge>
          </div>

          {isMobile ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              Live screen sharing is available on <strong>Laptop / Desktop</strong> browsers only. Please open your login on a laptop/desktop computer to share your screen.
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {!screenSharing ? (
                <button
                  type="button"
                  onClick={startLiveLaptopScreenShare}
                  disabled={!consent.trackingActive}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-40"
                >
                  <Monitor className="w-4 h-4" />
                  Share Live Screen
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopScreenSharing}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700"
                >
                  <MonitorOff className="w-4 h-4" />
                  Stop Live Screen
                </button>
              )}
            </div>
          )}

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-slate-700">16:9 Live Preview (WebRTC · Zero Storage)</p>
              {screenSharing && (
                <span className="text-[11px] font-semibold text-emerald-700">LIVE · 0s lag</span>
              )}
            </div>
            <div className="w-full aspect-video rounded-md border border-slate-300 bg-slate-950 overflow-hidden flex items-center justify-center">
              {screenSharing ? (
                <video
                  ref={screenVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-center px-4 text-xs text-slate-400">
                  <Monitor className="w-7 h-7 mx-auto mb-1.5 text-slate-500" />
                  <p>16:9 Live Laptop Screen Preview</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Click &ldquo;Share Live Screen&rdquo; and choose &ldquo;Entire Screen&rdquo; to stream all apps live.
                  </p>
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
