export interface LiveSharerMeta {
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  deviceType: string;
}

export interface LiveStreamItem extends LiveSharerMeta {
  stream: MediaStream | null;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function getScreenWsUrl(): string {
  const apiUrl = import.meta.env.VITE_API_URL ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '') : '';
  if (apiUrl) {
    return apiUrl.replace(/^http/i, 'ws') + '/api/screen/live';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/screen/live`;
}

export function startSharerSignaling(
  stream: MediaStream,
  deviceType: string
): () => void {
  const token = localStorage.getItem('nexus_access_token');
  if (!token) return () => {};

  let closed = false;
  const peers = new Map<string, RTCPeerConnection>();
  const pendingIce = new Map<string, RTCIceCandidateInit[]>();
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(getScreenWsUrl());

    ws.onopen = () => {
      ws?.send(JSON.stringify({ type: 'auth', token, role: 'sharer', deviceType }));
    };

    ws.onmessage = async (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.type === 'watch' && msg.viewerId) {
          const viewerId = String(msg.viewerId);
          peers.get(viewerId)?.close();
          pendingIce.set(viewerId, []);
          const pc = new RTCPeerConnection(ICE_CONFIG);
          peers.set(viewerId, pc);

          for (const track of stream.getTracks()) {
            pc.addTrack(track, stream);
          }

          pc.onicecandidate = (e) => {
            if (e.candidate && ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'sharer-ice', viewerId, candidate: e.candidate }));
            }
          };

          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'offer', viewerId, sdp: offer }));
          }
        } else if (msg.type === 'answer' && msg.viewerId && msg.sdp) {
          const viewerId = String(msg.viewerId);
          const pc = peers.get(viewerId);
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const queued = pendingIce.get(viewerId) || [];
            pendingIce.set(viewerId, []);
            for (const c of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
          }
        } else if (msg.type === 'viewer-ice' && msg.viewerId && msg.candidate) {
          const viewerId = String(msg.viewerId);
          const pc = peers.get(viewerId);
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
          } else {
            const q = pendingIce.get(viewerId) || [];
            q.push(msg.candidate);
            pendingIce.set(viewerId, q);
          }
        }
      } catch {
        // ignore malformed signaling
      }
    };

    ws.onclose = () => {
      for (const pc of peers.values()) pc.close();
      peers.clear();
      if (!closed) {
        reconnectTimer = window.setTimeout(connect, 2500);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    for (const pc of peers.values()) pc.close();
    peers.clear();
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  };
}

export function startViewerSignaling(
  onUpdate: (items: LiveStreamItem[]) => void
): () => void {
  const token = localStorage.getItem('nexus_access_token');
  if (!token) return () => {};

  let closed = false;
  const peers = new Map<number, RTCPeerConnection>();
  const pendingIce = new Map<number, RTCIceCandidateInit[]>();
  const streams = new Map<number, MediaStream>();
  let metas: LiveSharerMeta[] = [];
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;

  const emit = () => {
    onUpdate(
      metas.map((m) => ({
        ...m,
        stream: streams.get(m.employeeId) ?? null,
      }))
    );
  };

  const ensurePeer = (employeeId: number) => {
    if (peers.has(employeeId)) return;
    pendingIce.set(employeeId, []);
    const pc = new RTCPeerConnection(ICE_CONFIG);
    peers.set(employeeId, pc);

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
      streams.set(employeeId, remoteStream);
      emit();
    };

    pc.onicecandidate = (e) => {
      if (e.candidate && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'viewer-ice', employeeId, candidate: e.candidate }));
      }
    };

    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'watch', employeeId }));
    }
  };

  const syncSharers = (nextSharers: LiveSharerMeta[]) => {
    metas = nextSharers;
    const activeIds = new Set(nextSharers.map((s) => s.employeeId));
    for (const [eid, pc] of peers.entries()) {
      if (!activeIds.has(eid)) {
        pc.close();
        peers.delete(eid);
        pendingIce.delete(eid);
        streams.delete(eid);
      }
    }
    for (const s of nextSharers) {
      ensurePeer(s.employeeId);
    }
    emit();
  };

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(getScreenWsUrl());

    ws.onopen = () => {
      ws?.send(JSON.stringify({ type: 'auth', token, role: 'viewer' }));
    };

    ws.onmessage = async (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if ((msg.type === 'ready' || msg.type === 'sharers') && Array.isArray(msg.sharers)) {
          syncSharers(msg.sharers);
        } else if (msg.type === 'offer' && msg.employeeId && msg.sdp) {
          const eid = Number(msg.employeeId);
          let pc = peers.get(eid);
          if (!pc) {
            ensurePeer(eid);
            pc = peers.get(eid)!;
          }
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const queued = pendingIce.get(eid) || [];
          pendingIce.set(eid, []);
          for (const c of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'answer', employeeId: eid, sdp: answer }));
          }
        } else if (msg.type === 'sharer-ice' && msg.employeeId && msg.candidate) {
          const eid = Number(msg.employeeId);
          const pc = peers.get(eid);
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
          } else {
            const q = pendingIce.get(eid) || [];
            q.push(msg.candidate);
            pendingIce.set(eid, q);
          }
        }
      } catch {
        // ignore malformed signaling
      }
    };

    ws.onclose = () => {
      for (const pc of peers.values()) pc.close();
      peers.clear();
      streams.clear();
      if (!closed) {
        emit();
        reconnectTimer = window.setTimeout(connect, 2500);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    for (const pc of peers.values()) pc.close();
    peers.clear();
    streams.clear();
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  };
}
