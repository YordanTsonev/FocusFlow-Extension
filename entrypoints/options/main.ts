
import { getSettings, settingsItem, statsItem, type Settings } from '@/utils/store';
import { dayKey, normalizeDomain } from '@/utils/domain';
import { validateSettings } from '@/utils/validate';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const timerForm = $<HTMLFormElement>('#timer-form');
type TimerFields = Record<
  'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes' | 'sessionsBeforeLongBreak' | 'notifications' | 'autoStartNext',
  HTMLInputElement
>;
const siteForm = $<HTMLFormElement>('#site-form');
const siteInput = $<HTMLInputElement>('#site-input');
const siteList = $<HTMLUListElement>('#site-list');

function flash(el: HTMLElement, text: string, kind: 'ok' | 'error' = 'ok') {
  el.textContent = text;
  el.className = `msg ${kind}`;
  if (kind === 'ok') setTimeout(() => el.textContent === text && (el.textContent = ''), 3000);
}


function fillTimerForm(s: Settings) {
  const f = timerForm.elements as unknown as TimerFields;
  f.focusMinutes.value = String(s.focusMinutes);
  f.shortBreakMinutes.value = String(s.shortBreakMinutes);
  f.longBreakMinutes.value = String(s.longBreakMinutes);
  f.sessionsBeforeLongBreak.value = String(s.sessionsBeforeLongBreak);
  f.notifications.checked = s.notifications;
  f.autoStartNext.checked = s.autoStartNext;
}

timerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = timerForm.elements as unknown as TimerFields;
  timerForm.querySelectorAll('input').forEach((i) => i.classList.remove('invalid'));

  const current = await getSettings();
  const candidate = {
    ...current,
    focusMinutes: f.focusMinutes.value,
    shortBreakMinutes: f.shortBreakMinutes.value,
    longBreakMinutes: f.longBreakMinutes.value,
    sessionsBeforeLongBreak: f.sessionsBeforeLongBreak.value,
    notifications: f.notifications.checked,
    autoStartNext: f.autoStartNext.checked,
  };
  const result = validateSettings(candidate);
  if (!result.ok) {
    for (const input of timerForm.querySelectorAll<HTMLInputElement>('input[type=number]')) {
      const v = Number(input.value);
      if (!Number.isInteger(v) || v < Number(input.min) || v > Number(input.max)) input.classList.add('invalid');
    }
    return flash($('#timer-msg'), result.errors.join(' '), 'error');
  }
  await settingsItem.setValue(result.settings);
  flash($('#timer-msg'), '✓ Запазено. Новите стойности важат от следващата фаза.');
});

function renderSites(sites: string[]) {
  siteList.replaceChildren();
  if (!sites.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Списъкът е празен.';
    siteList.appendChild(li);
    return;
  }
  for (const domain of sites) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = domain;
    const remove = document.createElement('button');
    remove.className = 'icon';
    remove.title = `Премахни ${domain}`;
    remove.textContent = '✕';
    remove.addEventListener('click', async () => {
      const s = await getSettings();
      await settingsItem.setValue({ ...s, blockedSites: s.blockedSites.filter((d) => d !== domain) });
    });
    li.append(name, remove);
    siteList.appendChild(li);
  }
}

siteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#site-msg');
  const r = normalizeDomain(siteInput.value);
  if (!r.ok) {
    siteInput.classList.add('invalid');
    return flash(msg, r.error, 'error');
  }
  siteInput.classList.remove('invalid');
  const s = await getSettings();
  if (s.blockedSites.includes(r.domain)) return flash(msg, `${r.domain} вече е в списъка.`, 'error');
  if (s.blockedSites.length >= 200) return flash(msg, 'Достигнат е лимитът от 200 сайта.', 'error');
  await settingsItem.setValue({ ...s, blockedSites: [...s.blockedSites, r.domain] });
  siteInput.value = '';
  flash(msg, `✓ ${r.domain} е добавен.`);
});
siteInput.addEventListener('input', () => siteInput.classList.remove('invalid'));

async function renderStats() {
  const stats = await statsItem.getValue();
  const days: { key: string; label: string; minutes: number; sessions: number; blocked: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const s = stats[key];
    days.push({
      key,
      label: d.toLocaleDateString('bg-BG', { weekday: 'short' }),
      minutes: s?.minutes ?? 0,
      sessions: s?.sessions ?? 0,
      blocked: s?.blockedAttempts ?? 0,
    });
  }
  const max = Math.max(25, ...days.map((d) => d.minutes));
  const chart = $('#chart');
  chart.replaceChildren();
  for (const d of days) {
    const col = document.createElement('div');
    col.className = 'col';
    col.title = `${d.key}: ${d.minutes} мин, ${d.sessions} сесии, ${d.blocked} блокирани опита`;
    const val = document.createElement('span');
    val.className = 'val';
    val.textContent = d.minutes ? String(d.minutes) : '';
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.style.height = `${(d.minutes / max) * 100}%`;
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = d.label;
    col.append(val, bar, label);
    chart.appendChild(col);
  }
  const sum = days.reduce(
    (a, d) => ({ m: a.m + d.minutes, s: a.s + d.sessions, b: a.b + d.blocked }),
    { m: 0, s: 0, b: 0 },
  );
  $('#totals').textContent = `Общо: ${sum.s} сесии · ${(sum.m / 60).toFixed(1)} ч фокус · ${sum.b} спрени разсейвания`;
}

const resetBtn = $<HTMLButtonElement>('#reset-stats');
let confirmTimer: number | undefined;
resetBtn.addEventListener('click', async () => {
  if (resetBtn.dataset.confirm !== 'yes') {
    resetBtn.dataset.confirm = 'yes';
    resetBtn.textContent = 'Сигурни ли сте? Кликнете пак';
    confirmTimer = window.setTimeout(() => {
      resetBtn.dataset.confirm = '';
      resetBtn.textContent = 'Изчисти статистиката';
    }, 4000);
    return;
  }
  clearTimeout(confirmTimer);
  resetBtn.dataset.confirm = '';
  resetBtn.textContent = 'Изчисти статистиката';
  await statsItem.setValue({});
});

$('#export').addEventListener('click', async () => {
  const blob = new Blob([JSON.stringify(await getSettings(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `focusflow-settings-${dayKey()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$<HTMLInputElement>('#import').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  const msg = $('#backup-msg');
  if (!file) return;
  if (file.size > 100_000) return flash(msg, 'Файлът е твърде голям.', 'error');
  try {
    const result = validateSettings(JSON.parse(await file.text()));
    if (!result.ok) return flash(msg, `Невалиден файл: ${result.errors.slice(0, 3).join(' ')}`, 'error');
    await settingsItem.setValue(result.settings);
    flash(msg, '✓ Настройките са импортирани.');
  } catch {
    flash(msg, 'Файлът не е валиден JSON.', 'error');
  }
});
async function init() {
  settingsItem.watch(async () => {
    const fresh = await getSettings();
    renderSites(fresh.blockedSites);
  });
  statsItem.watch(renderStats);

  const s = await getSettings();
  fillTimerForm(s);
  renderSites(s.blockedSites);
  await renderStats();
}
void init();
