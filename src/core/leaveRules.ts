// 休暇の札の文言と、札に出す時刻(ver 0.9.6)
// 休暇一覧(leave-board-webpart)の leaveRules.ts の leaveWindow・leaveTimeText と同じ結果になるようにしている
// (休暇の読み方は両方の画面で同じにする。休暇一覧の CLAUDE.md 4-3)。

import { LEAVE_BADGE_LABELS } from './labels';
import { ILeave, LeaveKind } from './types';
import { IWorkHours, minutesToTime, timeToMinutes } from './workHours';

/** 休みの時間。end は含まない */
export interface ILeaveWindow {
  start: string;
  end: string;
}

/**
 * 時刻が入っていないときに、会社の時間から決まる休みの時間の端。
 * 決まらない側(遅刻の終わり=出社する時刻・早退の始まり=帰る時刻)は undefined。その側の時刻がない前の行は札だけ(時刻を出さない)
 */
const BASE_WINDOWS: { [key in LeaveKind]: (h: IWorkHours) => { start?: string; end?: string } } = {
  fullDay: (h) => ({ start: h.start, end: h.end }),
  morning: (h) => ({ start: h.start, end: h.lunchStart }),
  afternoon: (h) => ({ start: h.lunchEnd, end: h.end }),
  late: (h) => ({ start: h.start }),
  early: (h) => ({ end: h.end }),
  // 知らない種類:時刻が両方入っているときだけ時刻を出す
  other: () => ({})
};

/** 札の文言(知らない種類は、選択肢の文字そのまま) */
export function leaveBadgeLabel(leave: Pick<ILeave, 'kind' | 'kindLabel'>): string {
  return leave.kind === 'other' ? (leave.kindLabel || '').trim() || '休暇' : LEAVE_BADGE_LABELS[leave.kind];
}

/**
 * 休みの時間。リストに時刻が入っていればそれを優先し、なければ会社の時間から決める。
 * 1日休暇は 'allDay'。決まらないとき(遅刻・早退で必要な時刻がない前の行など)は undefined
 */
export function leaveWindow(leave: ILeave, h: IWorkHours): ILeaveWindow | 'allDay' | undefined {
  if (leave.kind === 'fullDay') {
    return 'allDay';
  }
  const base = BASE_WINDOWS[leave.kind](h);
  // 読めない時刻(「8時」など)は入っていないものとして、会社の時間から決める(休暇一覧 ver 0.12.5 と同じ)
  const start = timeToMinutes(leave.startTime) !== undefined ? leave.startTime : base.start;
  const end = timeToMinutes(leave.endTime) !== undefined ? leave.endTime : base.end;
  const s = timeToMinutes(start);
  const e = timeToMinutes(end);
  if (s === undefined || e === undefined || s >= e) {
    return undefined;
  }
  return { start: minutesToTime(s), end: minutesToTime(e) };
}

/**
 * 札に小さく出す時刻(会社の時間と同じ端は省く)。
 * - 遅刻 '〜10:00'、早退 '15:00〜'(始業・終業から変えていれば両端を出す)
 * - 午前休・午後休は、会社の時間のとおりなら出さない(例外のときだけ '〜11:00' など)
 * - 時刻がわからないときは空
 */
export function leaveTimeText(leave: ILeave, h: IWorkHours): string {
  const w = leaveWindow(leave, h);
  if (w === 'allDay' || !w) {
    return '';
  }
  const base = BASE_WINDOWS[leave.kind](h);
  const startIsBase = !!base.start && w.start === base.start;
  const endIsBase = !!base.end && w.end === base.end;
  if (startIsBase && endIsBase) {
    return '';
  }
  if (startIsBase) {
    return '〜' + w.end;
  }
  if (endIsBase) {
    return w.start + '〜';
  }
  return w.start + '〜' + w.end;
}
