export const colors = {
  primary: '#1f6feb',
  primaryDark: '#1550b8',
  primaryLight: '#e8f0fe',
  bg: '#f5f7fb',
  card: '#ffffff',
  text: '#1c2333',
  muted: '#6b7489',
  line: '#e3e7ef',
  green: '#1a7f37',
  greenLight: '#dafbe1',
  red: '#cf222e',
  redLight: '#ffebe9',
  amber: '#b76e00',
  amberLight: '#fff1d6',
  white: '#ffffff',
};

export const radius = 12;

export const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (d) => new Date(d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDateTime = (d) => `${fmtDate(d)}, ${fmtTime(d)}`;
export const shortAddress = (a = '') => a.split(',').slice(0, 2).join(',');

export const STATUS_LABELS = {
  pending: 'Pending',
  accepted: 'Confirmed',
  boarded: 'On board',
  completed: 'Completed',
  declined: 'Declined',
  expired: 'Expired',
  cancelled: 'Cancelled',
  no_show: 'No-show',
  open: 'Open',
  in_progress: 'In progress',
};

export const statusColor = (s) =>
  ({ accepted: colors.green, boarded: colors.green, completed: colors.muted, pending: colors.amber, open: colors.primary, in_progress: colors.green }[s] || colors.red);
