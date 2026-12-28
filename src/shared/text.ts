/** The app is in English for everyone, so its dates are too. The month is spelled out: 03/04 changes meaning from one country to another. */
export const LOCALE = 'en-US';

/** For text the person may send to someone else: no Windows user name, email or key. */
export const withoutPersonal = (text: string) =>
  text
    .replace(/[a-z]:([\\/]+)Users\1[^\\/:*?"<>|\r\n]+/gi, '%USERPROFILE%')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi, '***')
    .replace(/\b(sk-|eyJ)[\w.-]{6,}/g, '$1***');

export const shortDate = (iso: string) => new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' }).format(new Date(iso));
/** Day and month, for narrow places. The year only shows when it isn't the current one. */
export const dayDate = (iso: string, today = new Date()) => {
  const date = new Date(iso);
  return date.getFullYear() === today.getFullYear() ? new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' }).format(date) : shortDate(iso);
};
export const dateTime = (iso: string) => new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
