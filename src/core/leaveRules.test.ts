import { leaveBadgeLabel, leaveTimeText, leaveWindow } from './leaveRules';
import { ILeave } from './types';
import { DEFAULT_WORK_HOURS, normalizeWorkHours, timeToMinutes } from './workHours';

// 休暇一覧(leave-board-webpart)の leaveRules.test.ts と同じ結果になることを確かめる
const H = DEFAULT_WORK_HOURS; // 08:00 / 12:00〜13:00 / 17:30

function lv(kind: ILeave['kind'], startTime?: string, endTime?: string): ILeave {
  return { id: 1, workerId: 1, date: '2026-12-01', kind, startTime, endTime };
}

describe('会社の時間', () => {
  it('時刻を分に直す(「9:30」・全角もそろえる。読めない値は undefined)', () => {
    expect(timeToMinutes('08:30')).toBe(510);
    expect(timeToMinutes('9:30')).toBe(570);
    expect(timeToMinutes('10:00')).toBe(600);
    expect(timeToMinutes('24:00')).toBe(1440);
    expect(timeToMinutes('8時')).toBeUndefined();
    expect(timeToMinutes('25:00')).toBeUndefined();
    expect(timeToMinutes('')).toBeUndefined();
  });

  it('設定の値を整える(空欄・読めない値・順番がおかしいときは初期値)', () => {
    expect(normalizeWorkHours(undefined)).toEqual(H);
    expect(normalizeWorkHours({ start: '8:30', end: '' })).toEqual({ ...H, start: '08:30' });
    expect(normalizeWorkHours({ start: '13:00' })).toEqual(H);
  });
});

describe('休暇の札の文言', () => {
  it('種類ごとの文言。知らない種類は選択肢の文字', () => {
    expect(leaveBadgeLabel({ kind: 'late' })).toBe('遅刻');
    expect(leaveBadgeLabel({ kind: 'morning' })).toBe('午前休');
    expect(leaveBadgeLabel({ kind: 'other', kindLabel: '時間休' })).toBe('時間休');
    expect(leaveBadgeLabel({ kind: 'other' })).toBe('休暇');
  });
});

describe('休みの時間', () => {
  it('時刻が入っていればそれを優先する', () => {
    expect(leaveWindow(lv('morning', '08:00', '11:00'), H)).toEqual({ start: '08:00', end: '11:00' });
    expect(leaveWindow(lv('late', '8:00', '9:30'), H)).toEqual({ start: '08:00', end: '09:30' });
  });

  it('時刻がなければ会社の時間から決める。決まらない側があれば undefined', () => {
    expect(leaveWindow(lv('fullDay'), H)).toBe('allDay');
    expect(leaveWindow(lv('morning'), H)).toEqual({ start: '08:00', end: '12:00' });
    expect(leaveWindow(lv('afternoon'), H)).toEqual({ start: '13:00', end: '17:30' });
    expect(leaveWindow(lv('late'), H)).toBeUndefined();
    expect(leaveWindow(lv('early'), H)).toBeUndefined();
    expect(leaveWindow(lv('other'), H)).toBeUndefined();
  });

  it('読めない時刻は入っていないものとして扱う。始まりが終わりより後なら undefined', () => {
    expect(leaveWindow(lv('late', '8時', '10:00'), H)).toEqual({ start: '08:00', end: '10:00' });
    expect(leaveWindow(lv('early', '15時', ''), H)).toBeUndefined();
    expect(leaveWindow(lv('morning', '12:00', '09:00'), H)).toBeUndefined();
  });
});

describe('札に出す時刻(会社の時間と同じ端は省く)', () => {
  it('遅刻は「〜出社する時刻」、早退は「帰る時刻〜」', () => {
    expect(leaveTimeText(lv('late', '08:00', '10:00'), H)).toBe('〜10:00');
    expect(leaveTimeText(lv('late', '', '10:00'), H)).toBe('〜10:00');
    expect(leaveTimeText(lv('early', '15:00', '17:30'), H)).toBe('15:00〜');
    expect(leaveTimeText(lv('early', '15:00', ''), H)).toBe('15:00〜');
  });

  it('始業・終業から変えていれば両端を出す', () => {
    expect(leaveTimeText(lv('late', '09:00', '10:00'), H)).toBe('09:00〜10:00');
    expect(leaveTimeText(lv('early', '15:00', '17:00'), H)).toBe('15:00〜17:00');
  });

  it('午前休・午後休は会社の時間のとおりなら出さない。ちがうときだけ出す', () => {
    expect(leaveTimeText(lv('morning'), H)).toBe('');
    expect(leaveTimeText(lv('morning', '08:00', '12:00'), H)).toBe('');
    expect(leaveTimeText(lv('afternoon', '13:00', '17:30'), H)).toBe('');
    expect(leaveTimeText(lv('morning', '08:00', '11:00'), H)).toBe('〜11:00');
    expect(leaveTimeText(lv('afternoon', '14:00', '17:30'), H)).toBe('14:00〜');
  });

  it('時刻がわからないとき・1日休暇は出さない', () => {
    expect(leaveTimeText(lv('late'), H)).toBe('');
    expect(leaveTimeText(lv('early'), H)).toBe('');
    expect(leaveTimeText(lv('fullDay'), H)).toBe('');
  });

  it('知らない種類は、両方の時刻があるときだけ出す', () => {
    expect(leaveTimeText(lv('other', '14:00', '16:00'), H)).toBe('14:00〜16:00');
    expect(leaveTimeText(lv('other', '14:00', ''), H)).toBe('');
  });
});
