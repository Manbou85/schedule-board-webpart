// 会社の時間(始業・昼休み・終業)と、時刻の計算
// 時刻は 'HH:MM'(2けた)の文字列で持ち、計算するときだけ「0時からの分」(例 '08:30' → 510)に直す。
// 休暇一覧(leave-board-webpart)の workHours.ts と同じ考え方。休暇の札の時刻を両方の画面で同じにするため(ver 0.9.6)。
// (休暇一覧にある「時刻の刻み」は登録フォームのためのもので、行動予定表では使わないので持たない)

import { normalizeTime } from './dateUtils';

/** 会社の時間(WEBパーツの設定で変更できる。休暇一覧の設定と同じ値にする) */
export interface IWorkHours {
  /** 始業 */
  start: string;
  /** 昼休みの始まり(午前休の終わり) */
  lunchStart: string;
  /** 昼休みの終わり(午後休の始まり) */
  lunchEnd: string;
  /** 終業 */
  end: string;
}

export const DEFAULT_WORK_HOURS: IWorkHours = {
  start: '08:00',
  lunchStart: '12:00',
  lunchEnd: '13:00',
  end: '17:30'
};

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/** 'HH:MM' → 0時からの分。'24:00' まで読める。'9:30'・全角もそろえて読む。時刻の形でなければ undefined */
export function timeToMinutes(value: string | undefined): number | undefined {
  const m = /^(\d{2}):(\d{2})$/.exec(normalizeTime(value));
  if (!m) {
    return undefined;
  }
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) {
    return undefined;
  }
  return h * 60 + min;
}

/** 0時からの分 → 'HH:MM' */
export function minutesToTime(minutes: number): string {
  const m = Math.max(0, Math.min(24 * 60, Math.round(minutes)));
  return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
}

/** 正しい時刻か('9:30' や全角も、そろえれば正しいなら true) */
export function isValidTime(value: string | undefined): boolean {
  return timeToMinutes(value) !== undefined;
}

/**
 * WEBパーツの設定の値を整える。時刻の形でない・順番がおかしい(始業 < 昼休み < 終業 でない)ときは初期値にもどす。
 * 設定のまちがいで画面が止まらないようにするため
 */
export function normalizeWorkHours(input: Partial<IWorkHours> | undefined): IWorkHours {
  const src = input || {};
  const pick = (v: string | undefined, fallback: string): string => (isValidTime(v) ? normalizeTime(v) : fallback);
  const d = DEFAULT_WORK_HOURS;
  const hours: IWorkHours = {
    start: pick(src.start, d.start),
    lunchStart: pick(src.lunchStart, d.lunchStart),
    lunchEnd: pick(src.lunchEnd, d.lunchEnd),
    end: pick(src.end, d.end)
  };
  const s = timeToMinutes(hours.start) as number;
  const ls = timeToMinutes(hours.lunchStart) as number;
  const le = timeToMinutes(hours.lunchEnd) as number;
  const e = timeToMinutes(hours.end) as number;
  if (!(s < ls && ls <= le && le < e)) {
    return { ...d };
  }
  return hours;
}
