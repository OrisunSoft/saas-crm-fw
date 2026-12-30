import React, { useEffect, useRef, useState } from 'react';
import { Camera, ScanFace, Search, Trash2, Upload } from 'lucide-react';
import { CameraView } from '../../components/CameraView';
import { Avatar } from '../../components/EmployeeCard';
import { Badge, Modal, PageHeader, plainButton, primaryButton, Table } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';
import { useCamera } from '../../lib/useCamera';

interface Person {
  id: number;
  full_name: string;
  employee_code: string;
  designation_name: string | null;
  profile_photo: string | null;
  registered_at: string | null;
  registered_by: string | null;
}

function fileToBase64Jpeg(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxW = 640;
      const scale = Math.min(1, maxW / (img.naturalWidth || maxW));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || maxW) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 480) * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.88).split(',')[1]);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read photo'));
    };
    img.src = url;
  });
}

/** Takes the photos of one person. The camera only runs while this is open. */
function RegisterFace({ person, onSaved }: { person: Person; onSaved: () => void }) {
  const camera = useCamera();
  const fileRef = useRef<HTMLInputElement>(null);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const photos = await camera.takePhotos(3, 350);
      await api.post(`/attendance/face/people/${person.id}`, { consent, photos });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFileCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaving(true);
    setError('');
    try {
      const b64 = await fileToBase64Jpeg(file);
      await api.post(`/attendance/face/people/${person.id}`, { consent, photos: [b64, b64] });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <CameraView camera={camera} className="aspect-[4/3]" />
      <p className="text-slate-600">
        {t('Good light, face in the oval, no cap or dark glasses. Look straight at the camera.')}
      </p>
      <label className="flex items-start gap-2.5">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5"
        />
        {t('{name} agrees that their face is saved and used only for attendance.', {
          name: person.full_name,
        })}
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <button
          onClick={save}
          disabled={!consent || !camera.ready || saving}
          className={`w-full !py-3 !text-sm ${primaryButton}`}
        >
          <Camera className="h-4 w-4" />
          {saving ? t('Hold still...') : t('Take photos and save')}
        </button>
        {!camera.ready && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="user"
              onChange={handleFileCapture}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={!consent || saving}
              className={`w-full !py-2.5 !text-sm ${plainButton}`}
            >
              <Upload className="h-4 w-4" />
              {saving ? t('Saving...') : t('Take Selfie / Upload Photo (Works without HTTPS)')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function AttendanceFacePage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [people, setPeople] = useState<Person[]>([]);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState<Person | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);

  const load = () =>
    api
      .get('/attendance/face/people')
      .then((res) => setPeople(res.data))
      .catch((err) => toast(errorMessage(err), 'error'));
  useEffect(() => {
    load();
  }, []);

  const remove = async () => {
    try {
      await api.delete(`/attendance/face/people/${removing!.id}`);
      toast(t('Face deleted'), 'success');
      setRemoving(null);
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const shown = people.filter((p) =>
    `${p.full_name} ${p.employee_code}`.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div>
      <PageHeader
        title={t('Face Registration')}
        subtitle={t('{done} of {all} people are registered', {
          done: people.filter((p) => p.registered_at).length,
          all: people.length,
        })}
        actions={
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t('Search')}
              placeholder={t('Search name or code')}
              className="w-56 rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs"
            />
          </div>
        }
      />

      <Table headings={[t('Employee'), t('Face'), '']}>
        {shown.map((p) => (
          <tr key={p.id}>
            <td className="px-4 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={p.full_name} photo={p.profile_photo} className="h-10 w-10 text-xs" />
                <div>
                  <p className="font-medium text-slate-900">{p.full_name}</p>
                  <p className="text-slate-500">
                    {[p.employee_code, p.designation_name].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </div>
            </td>
            <td className="px-4 py-3">
              {p.registered_at ? (
                <>
                  <Badge variant="emerald">{t('Registered')}</Badge>
                  <p className="mt-1 text-slate-500">
                    {formatInTimezone(p.registered_at, tenant?.timezone)}
                    {p.registered_by && ` · ${p.registered_by}`}
                  </p>
                </>
              ) : (
                <Badge variant="amber">{t('Not registered')}</Badge>
              )}
            </td>
            <td className="px-4 py-3">
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setActive(p)}
                  className={p.registered_at ? plainButton : primaryButton}
                >
                  <ScanFace className="h-4 w-4" />
                  {p.registered_at ? t('Take again') : t('Register')}
                </button>
                {p.registered_at && (
                  <button
                    onClick={() => setRemoving(p)}
                    aria-label={t('Delete the face of {name}', { name: p.full_name })}
                    className={`text-rose-600 ${plainButton}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </td>
          </tr>
        ))}
        {shown.length === 0 && (
          <tr>
            <td colSpan={3} className="px-4 py-8 text-center text-slate-500">
              {t('No matches found')}
            </td>
          </tr>
        )}
      </Table>

      <Modal open={Boolean(active)} onClose={() => setActive(null)} title={active?.full_name ?? ''}>
        {active && (
          <RegisterFace
            person={active}
            onSaved={() => {
              toast(t('Face of {name} saved', { name: active.full_name }), 'success');
              setActive(null);
              load();
            }}
          />
        )}
      </Modal>
      <Modal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('Delete this face?')}
        maxWidth="max-w-md"
      >
        <p>{t('{name} cannot check in by face until it is registered again.', { name: removing?.full_name ?? '' })}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setRemoving(null)} className={plainButton}>
            {t('Cancel')}
          </button>
          <button onClick={remove} className={primaryButton}>
            {t('Delete')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
