import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Card, SkeletonRows } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { Client } from '../../lib/clients';
import { t } from '../../lib/i18n';

/** Lets only a Super Admin in, and loads the clients that all pages here use. */
export function SuperAdminLayout() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { pathname } = useLocation();
  const [clients, setClients] = useState<Client[] | null>(null);
  const isAdmin = Boolean(user?.isPlatformAdmin);

  const reload = async () => {
    try {
      setClients((await api.get('/super-admin/tenants')).data);
    } catch (err) {
      toast(errorMessage(err, t('Failed to load the admin panel')), 'error');
    }
  };

  useEffect(() => {
    if (isAdmin) reload();
  }, [isAdmin, pathname]);

  if (!isAdmin) return <Navigate to="/" replace />;
  if (!clients) {
    return (
      <Card>
        <SkeletonRows />
      </Card>
    );
  }
  return <Outlet context={{ clients, reload }} />;
}
