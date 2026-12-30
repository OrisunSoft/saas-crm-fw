// While this is set, every page of this browser opens the kiosk. Only signing out ends it,
// so nobody can walk from the tablet at the door into the rest of the app.
const KEY = 'nexus_kiosk';

export const isKiosk = () => localStorage.getItem(KEY) === '1';
export const enterKiosk = () => localStorage.setItem(KEY, '1');
export const leaveKiosk = () => localStorage.removeItem(KEY);
